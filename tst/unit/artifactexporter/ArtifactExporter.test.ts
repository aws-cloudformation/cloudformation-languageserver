import { join } from 'path';
import { pathToFileURL } from 'url';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ArtifactExporter } from '../../../src/artifactexporter/ArtifactExporter';
import { DocumentType } from '../../../src/document/Document';
import { S3Service } from '../../../src/services/S3Service';

vi.mock('../../../src/services/S3Service');

const FIXTURES_DIR = join(__dirname, '..', '..', 'resources', 'templates', 'artifact');

describe('ArtifactExporter', () => {
    let mockS3Service: S3Service;
    const templatePath = pathToFileURL(join(FIXTURES_DIR, 'template.yaml')).href;

    const BASIC_TEMPLATE = 'Resources:\n  Bucket:\n    Type: AWS::S3::Bucket';

    const LAMBDA_TEMPLATE = `
Resources:
  MyFunction:
    Type: AWS::Lambda::Function
    Properties:
      Code: ./code
      Runtime: nodejs18.x
      Handler: index.handler
      FunctionName: MyTestFunction
      Timeout: 30
      MemorySize: 256
`;

    const SERVERLESS_TEMPLATE = `
Resources:
  MyFunction:
    Type: AWS::Serverless::Function
    Properties:
      CodeUri: ./code
      Runtime: python3.9
      Handler: app.lambda_handler
      Description: Test serverless function
      Timeout: 60
      MemorySize: 512
`;

    const S3_URL_TEMPLATE = `
Resources:
  MyFunction:
    Type: AWS::Lambda::Function
    Properties:
      Code: s3://existing-bucket/code.zip
      Runtime: nodejs18.x
      Handler: index.handler
      FunctionName: ExistingFunction
      Timeout: 45
`;

    const appSyncTemplate = (resourceType: string) => `
Resources:
  MyMapping:
    Type: ${resourceType}
    Properties:
      RequestMappingTemplateS3Location: ./req.vtl
      ResponseMappingTemplateS3Location: ./resp.vtl
`;

    const glueTemplate = (scriptLocation: string) => `
Resources:
  MyJob:
    Type: AWS::Glue::Job
    Properties:
      Role: GlueRole
      Command:
        Name: glueetl
        ScriptLocation: ${scriptLocation}
`;

    const CODE_COMMIT_TEMPLATE = `
Resources:
  MyRepository:
    Type: AWS::CodeCommit::Repository
    Properties:
      RepositoryName: MyRepository
      Code:
        BranchName: main
        S3: ./code
`;

    beforeEach(() => {
        vi.clearAllMocks();
        mockS3Service = {
            putObjectContent: vi.fn(),
            putObjectFromFile: vi.fn().mockResolvedValue({ VersionId: 'v123' }),
        } as any;
    });

    describe('getTemplateArtifacts', () => {
        it('should identify Lambda function artifacts', () => {
            const exporter = new ArtifactExporter(mockS3Service, DocumentType.YAML, templatePath, LAMBDA_TEMPLATE);

            const artifacts = exporter.getTemplateArtifacts();
            expect(artifacts).toEqual([
                {
                    resourceType: 'AWS::Lambda::Function',
                    filePath: './code',
                },
            ]);
        });

        it('should identify Serverless function artifacts', () => {
            const exporter = new ArtifactExporter(mockS3Service, DocumentType.YAML, templatePath, SERVERLESS_TEMPLATE);

            const artifacts = exporter.getTemplateArtifacts();
            expect(artifacts).toEqual([
                {
                    resourceType: 'AWS::Serverless::Function',
                    filePath: './code',
                },
            ]);
        });

        it.each(['AWS::AppSync::Resolver', 'AWS::AppSync::FunctionConfiguration'])(
            'should identify request and response mapping templates of %s',
            (resourceType) => {
                const exporter = new ArtifactExporter(
                    mockS3Service,
                    DocumentType.YAML,
                    templatePath,
                    appSyncTemplate(resourceType),
                );

                expect(exporter.getTemplateArtifacts()).toEqual([
                    { resourceType, filePath: './req.vtl' },
                    { resourceType, filePath: './resp.vtl' },
                ]);
            },
        );

        it.each([
            ['AWS::Glue::Job', './Scripts/Job.py', glueTemplate('./Scripts/Job.py')],
            ['AWS::CodeCommit::Repository', './code', CODE_COMMIT_TEMPLATE],
        ])('should identify nested artifact property of %s', (resourceType, filePath, content) => {
            const exporter = new ArtifactExporter(mockS3Service, DocumentType.YAML, templatePath, content);

            expect(exporter.getTemplateArtifacts()).toEqual([{ resourceType, filePath }]);
        });

        it.each([
            ['S3 URL', glueTemplate('s3://existing-bucket/job.py')],
            ['HTTPS URL', glueTemplate('https://existing-bucket.s3.amazonaws.com/job.py')],
            ['dynamic reference', glueTemplate("'{{resolve:ssm:/glue/script-location}}'")],
            ['intrinsic function', glueTemplate('!Ref ScriptLocation')],
            ['missing parent', 'Resources:\n  MyJob:\n    Type: AWS::Glue::Job\n    Properties:\n      Role: GlueRole'],
            [
                'null parent',
                'Resources:\n  MyJob:\n    Type: AWS::Glue::Job\n    Properties:\n      Role: GlueRole\n      Command:',
            ],
        ])('should not identify a nested property without a local path: %s', (_, content) => {
            const exporter = new ArtifactExporter(mockS3Service, DocumentType.YAML, templatePath, content);

            expect(exporter.getTemplateArtifacts()).toEqual([]);
        });
    });

    describe('export', () => {
        it('should create template with valid parameters', () => {
            const template = new ArtifactExporter(
                mockS3Service,
                DocumentType.YAML,
                pathToFileURL(join(FIXTURES_DIR, 'path/to/template.yaml')).href,
                BASIC_TEMPLATE,
            );
            expect(template).toBeDefined();
        });

        it('should export template', async () => {
            const template = new ArtifactExporter(
                mockS3Service,
                DocumentType.YAML,
                pathToFileURL(join(FIXTURES_DIR, 'path/to/template.yaml')).href,
                BASIC_TEMPLATE,
            );
            const result = await template.export('test-bucket');
            expect(result).toBeDefined();
        });

        it('should update Lambda function Code to S3 reference', async () => {
            const exporter = new ArtifactExporter(mockS3Service, DocumentType.YAML, templatePath, LAMBDA_TEMPLATE);

            const result = await exporter.export('test-bucket');

            expect(mockS3Service.putObjectFromFile).toHaveBeenCalledWith(
                expect.stringMatching(/\.zip$/),
                'test-bucket',
                expect.stringMatching(/^artifact\/.*\.zip$/),
            );

            const resources = (result as any).Resources;
            expect(resources.MyFunction.Properties.Code).toEqual({
                S3Bucket: 'test-bucket',
                S3Key: expect.stringMatching(/^artifact\/.*\.zip$/),
                S3ObjectVersion: 'v123',
            });
            expect(resources.MyFunction.Properties.Runtime).toBe('nodejs18.x');
            expect(resources.MyFunction.Properties.Handler).toBe('index.handler');
            expect(resources.MyFunction.Properties.FunctionName).toBe('MyTestFunction');
            expect(resources.MyFunction.Properties.Timeout).toBe(30);
            expect(resources.MyFunction.Properties.MemorySize).toBe(256);
        });

        it('should update Serverless function CodeUri to S3 URL', async () => {
            const exporter = new ArtifactExporter(mockS3Service, DocumentType.YAML, templatePath, SERVERLESS_TEMPLATE);

            const result = await exporter.export('my-bucket');

            expect(mockS3Service.putObjectFromFile).toHaveBeenCalledWith(
                expect.stringMatching(/\.zip$/),
                'my-bucket',
                expect.stringMatching(/^artifact\/.*\.zip$/),
            );

            const resources = (result as any).Resources;
            expect(resources.MyFunction.Properties.CodeUri).toMatch(/^s3:\/\/my-bucket\/artifact\/.*\.zip$/);
            expect(resources.MyFunction.Properties.Runtime).toBe('python3.9');
            expect(resources.MyFunction.Properties.Handler).toBe('app.lambda_handler');
            expect(resources.MyFunction.Properties.Description).toBe('Test serverless function');
            expect(resources.MyFunction.Properties.Timeout).toBe(60);
            expect(resources.MyFunction.Properties.MemorySize).toBe(512);
        });

        it.each(['AWS::AppSync::Resolver', 'AWS::AppSync::FunctionConfiguration'])(
            'should update request and response mapping templates of %s to S3 URLs',
            async (resourceType) => {
                const exporter = new ArtifactExporter(
                    mockS3Service,
                    DocumentType.YAML,
                    templatePath,
                    appSyncTemplate(resourceType),
                );

                const result = await exporter.export('test-bucket');

                expect(mockS3Service.putObjectFromFile).toHaveBeenCalledTimes(2);
                expect((result as any).Resources.MyMapping.Properties).toEqual({
                    RequestMappingTemplateS3Location: expect.stringMatching(
                        /^s3:\/\/test-bucket\/artifact\/req-\d+\.vtl$/,
                    ),
                    ResponseMappingTemplateS3Location: expect.stringMatching(
                        /^s3:\/\/test-bucket\/artifact\/resp-\d+\.vtl$/,
                    ),
                });
            },
        );

        it('should update Glue job Command.ScriptLocation to S3 URL', async () => {
            const exporter = new ArtifactExporter(
                mockS3Service,
                DocumentType.YAML,
                templatePath,
                glueTemplate('./code/app.py'),
            );

            const result = await exporter.export('test-bucket');

            expect(mockS3Service.putObjectFromFile).toHaveBeenCalledWith(
                join(FIXTURES_DIR, 'code', 'app.py'),
                'test-bucket',
                expect.stringMatching(/^artifact\/app-\d+\.py$/),
            );
            expect((result as any).Resources.MyJob.Properties).toEqual({
                Role: 'GlueRole',
                Command: {
                    Name: 'glueetl',
                    ScriptLocation: expect.stringMatching(/^s3:\/\/test-bucket\/artifact\/app-\d+\.py$/),
                },
            });
        });

        it('should update CodeCommit repository Code.S3 to S3 reference', async () => {
            const exporter = new ArtifactExporter(mockS3Service, DocumentType.YAML, templatePath, CODE_COMMIT_TEMPLATE);

            const result = await exporter.export('test-bucket');

            expect((result as any).Resources.MyRepository.Properties).toEqual({
                RepositoryName: 'MyRepository',
                Code: {
                    BranchName: 'main',
                    S3: {
                        Bucket: 'test-bucket',
                        Key: expect.stringMatching(/^artifact\/.*\.zip$/),
                        ObjectVersion: 'v123',
                    },
                },
            });
        });

        it.each(['', ' ', 'S3://bucket/job.py', 'HtTp://example.com/job.py', 'HTTPS://example.com/job.py'])(
            'should leave Glue script location %j out of the local artifacts and the upload',
            async (scriptLocation) => {
                const content = glueTemplate(JSON.stringify(scriptLocation));
                const exporter = new ArtifactExporter(mockS3Service, DocumentType.YAML, templatePath, content);

                expect(exporter.getTemplateArtifacts()).toEqual([]);
                expect(await exporter.export('test-bucket')).toMatchObject({
                    Resources: { MyJob: { Properties: { Command: { ScriptLocation: scriptLocation } } } },
                });
                expect(mockS3Service.putObjectFromFile).not.toHaveBeenCalled();
            },
        );

        it('should not modify existing S3 URLs', async () => {
            const exporter = new ArtifactExporter(mockS3Service, DocumentType.YAML, templatePath, S3_URL_TEMPLATE);

            const result = await exporter.export('test-bucket');

            const resources = (result as any).Resources;
            expect(resources.MyFunction.Properties.Code).toBe('s3://existing-bucket/code.zip');
            expect(resources.MyFunction.Properties.Runtime).toBe('nodejs18.x');
            expect(resources.MyFunction.Properties.Handler).toBe('index.handler');
            expect(resources.MyFunction.Properties.FunctionName).toBe('ExistingFunction');
            expect(resources.MyFunction.Properties.Timeout).toBe(45);
            expect(mockS3Service.putObjectFromFile).not.toHaveBeenCalled();
        });
    });
});
