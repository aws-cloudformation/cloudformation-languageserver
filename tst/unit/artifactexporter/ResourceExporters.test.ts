import { existsSync, statSync, copyFileSync, rmSync } from 'fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    isLocalArtifactPath,
    isLocalFile,
    RESOURCES_EXPORT_LIST,
    RESOURCE_EXPORTER_MAP,
} from '../../../src/artifactexporter/ResourceExporters';
import { S3Service } from '../../../src/services/S3Service';

vi.mock('../../../src/services/S3Service');
vi.mock('../../../src/artifactexporter/ArtifactExporter');
vi.mock('fs', () => ({
    existsSync: vi.fn(),
    mkdtempSync: vi.fn().mockReturnValue('/tmp/cfn-123'),
    copyFileSync: vi.fn(),
    rmSync: vi.fn(),
    createWriteStream: vi.fn().mockReturnValue({
        on: vi.fn((event, callback) => {
            if (event === 'close') callback();
        }),
    }),
    statSync: vi.fn(),
    readFileSync: vi.fn().mockReturnValue('template content'),
    openSync: vi.fn().mockReturnValue(1),
    readSync: vi.fn().mockReturnValue(8),
    closeSync: vi.fn(),
}));
vi.mock('os', () => ({
    tmpdir: vi.fn().mockReturnValue('/tmp'),
}));
vi.mock('path', () => {
    const mockPath = {
        join: vi.fn().mockImplementation((...args) => args.join('/')),
        basename: vi.fn().mockImplementation((path) => path.split('/').pop()),
        extname: vi.fn().mockImplementation((path) => {
            const parts = path.split('.');
            return parts.length > 1 ? '.' + parts[parts.length - 1] : '';
        }),
    };
    return {
        default: mockPath,
        ...mockPath,
    };
});
vi.mock('url', () => ({
    pathToFileURL: vi.fn().mockReturnValue({ href: 'file:///template.yaml' }),
}));
vi.mock('archiver', () => ({
    default: vi.fn().mockReturnValue({
        pipe: vi.fn(),
        directory: vi.fn(),
        finalize: vi.fn().mockResolvedValue(undefined),
        on: vi.fn(),
    }),
}));
vi.mock('js-yaml', async (importOriginal) => {
    const actual = await importOriginal<typeof import('js-yaml')>();
    return {
        ...actual,
        dump: vi.fn().mockReturnValue('exported template'),
    };
});
vi.mock('../../../src/document/DocumentUtils', () => ({
    detectDocumentType: vi.fn().mockReturnValue({ type: 'YAML' }),
}));

describe('ResourceExporters', () => {
    let mockS3Service: S3Service;

    beforeEach(() => {
        vi.clearAllMocks();
        mockS3Service = {
            putObjectFromFile: vi.fn().mockResolvedValue({ VersionId: 'version123' }),
            putObjectContent: vi.fn().mockResolvedValue({}),
            getRegion: vi.fn().mockReturnValue('us-east-1'),
        } as any;
    });

    describe('isLocalArtifactPath', () => {
        it('should recognize S3 locations by their scheme alone', () => {
            expect(isLocalArtifactPath('s3://bucket/key')).toBe(false);
            expect(isLocalArtifactPath('S3://bucket')).toBe(false);
            expect(isLocalArtifactPath('s3://bucket/')).toBe(false);
            expect(isLocalArtifactPath('s3:///key')).toBe(false);
        });

        it('should recognize a local path with no scheme', () => {
            expect(isLocalArtifactPath('bucket/key')).toBe(true);
        });
    });

    describe('isLocalFile', () => {
        it('should return true for existing files', () => {
            vi.mocked(existsSync).mockReturnValue(true);
            vi.mocked(statSync).mockReturnValue({ isFile: () => true } as any);

            expect(isLocalFile('/path/to/file.txt')).toBe(true);
        });

        it('should return false for non-existing files', () => {
            vi.mocked(existsSync).mockReturnValue(false);

            expect(isLocalFile('/path/to/missing.txt')).toBe(false);
        });

        it('should return false for directories', () => {
            vi.mocked(existsSync).mockReturnValue(true);
            vi.mocked(statSync).mockReturnValue({ isFile: () => false } as any);

            expect(isLocalFile('/path/to/directory')).toBe(false);
        });
    });

    describe('RESOURCES_EXPORT_LIST', () => {
        it('should test all resource exporters from RESOURCES_EXPORT_LIST', async () => {
            vi.mocked(existsSync).mockReturnValue(true);
            vi.mocked(statSync).mockReturnValue({ isFile: () => true, isDirectory: () => false } as any);

            for (const ResourceClass of RESOURCES_EXPORT_LIST) {
                const resource = new ResourceClass(mockS3Service, 'test-bucket', 'prefix/');
                const resourceDict = { [resource.propertyName]: 'local-path' };

                await resource.export(resourceDict, './test-file', 'test-bucket', 'prefix/');

                expect(resource.resourceType).toBeDefined();
                expect(resource.propertyName).toBeDefined();
            }
        });

        it('should handle null properties based on packageNullProperty flag', async () => {
            vi.mocked(existsSync).mockReturnValue(true);
            vi.mocked(statSync).mockReturnValue({ isFile: () => true, isDirectory: () => false } as any);

            for (const ResourceClass of RESOURCES_EXPORT_LIST) {
                const resource = new ResourceClass(mockS3Service, 'test-bucket', 'prefix/');
                const resourceDict = {};

                await resource.export(resourceDict, './test-file', 'test-bucket', 'prefix/');

                // Test passes if no error is thrown
                expect(resource.resourceType).toBeDefined();
            }
        });

        it('should test specific resource types', () => {
            const resourceTypes = RESOURCES_EXPORT_LIST.map((ResourceClass) => {
                const resource = new ResourceClass(mockS3Service, 'test-bucket', 'prefix/');
                return resource.resourceType;
            });

            expect(resourceTypes).toContain('AWS::Serverless::Function');
            expect(resourceTypes).toContain('AWS::Lambda::Function');
            expect(resourceTypes).toContain('AWS::CloudFormation::Stack');
            expect(resourceTypes).toContain('AWS::Serverless::LayerVersion');
            expect(resourceTypes).toContain('AWS::Lambda::LayerVersion');
        });
    });

    describe('RESOURCE_EXPORTER_MAP', () => {
        it('should contain all expected resource types', () => {
            expect(RESOURCE_EXPORTER_MAP.has('AWS::Lambda::Function')).toBe(true);
            expect(RESOURCE_EXPORTER_MAP.has('AWS::Serverless::Function')).toBe(true);
            expect(RESOURCE_EXPORTER_MAP.has('AWS::ApiGateway::RestApi')).toBe(true);
            expect(RESOURCE_EXPORTER_MAP.has('AWS::CloudFormation::Stack')).toBe(true);
        });

        it('should instantiate resources from map correctly', () => {
            for (const [resourceType, resourceClasses] of RESOURCE_EXPORTER_MAP) {
                for (const ResourceClass of resourceClasses) {
                    const resource = new ResourceClass(mockS3Service);
                    expect(resource.resourceType).toBe(resourceType);
                    expect(resource.propertyName).toBeDefined();
                }
            }
        });

        it('should contain every exporter from RESOURCES_EXPORT_LIST', () => {
            const mappedClasses = [...RESOURCE_EXPORTER_MAP.values()].flat();

            expect(new Set(mappedClasses)).toEqual(new Set(RESOURCES_EXPORT_LIST));
        });
    });

    describe('Resource', () => {
        it('encodes URI-significant key characters without changing the uploaded key', async () => {
            vi.spyOn(Date, 'now').mockReturnValue(123);
            const [ResourceClass] = RESOURCE_EXPORTER_MAP.get('AWS::Serverless::Function')!;
            const resource = new ResourceClass(mockS3Service);
            const resourceDict: Record<string, unknown> = { CodeUri: './code.zip' };

            await resource.doExport(resourceDict, '/abs/code.zip', 'test-bucket', 'release files/#1%20');

            expect(mockS3Service.putObjectFromFile).toHaveBeenCalledWith(
                '/abs/code.zip',
                'test-bucket',
                'release files/#1%20/artifact/code-123.zip',
            );
            expect(resourceDict.CodeUri).toBe('s3://test-bucket/release%20files/%231%2520/artifact/code-123.zip');
        });
    });

    describe('CloudFormationStackResource', () => {
        // Regression test for https://github.com/aws-cloudformation/cloudformation-languageserver/issues/624:
        // nested-stack TemplateURL must be an HTTPS URL, not an s3:// URI, otherwise CloudFormation
        // rejects it with "Domain name specified in <bucket> is not a valid S3 domain".
        beforeEach(() => {
            vi.mocked(existsSync).mockReturnValue(true);
            vi.mocked(statSync).mockReturnValue({ isFile: () => true, isDirectory: () => false } as any);
        });

        it('should set TemplateURL to an HTTPS path-style S3 URL, not an s3:// URI', async () => {
            const [ResourceClass] = RESOURCE_EXPORTER_MAP.get('AWS::CloudFormation::Stack')!;
            const resource = new ResourceClass(mockS3Service);
            const resourceDict: Record<string, unknown> = { TemplateURL: './nested.yaml' };

            await resource.doExport(resourceDict, '/abs/nested.yaml', 'test-bucket', 'prefix');

            const templateUrl = resourceDict.TemplateURL as string;
            expect(templateUrl.startsWith('https://')).toBe(true);
            expect(templateUrl.startsWith('s3://')).toBe(false);
            expect(templateUrl).toMatch(
                /^https:\/\/s3\.us-east-1\.amazonaws\.com\/test-bucket\/prefix\/artifact\/nested-\d+\.yaml$/,
            );
            expect(mockS3Service.putObjectContent).toHaveBeenCalledWith(
                'exported template',
                'test-bucket',
                expect.any(String),
            );
        });

        it('should set Serverless::Application Location to an HTTPS URL', async () => {
            const [ResourceClass] = RESOURCE_EXPORTER_MAP.get('AWS::Serverless::Application')!;
            const resource = new ResourceClass(mockS3Service);
            const resourceDict: Record<string, unknown> = { Location: './app.yaml' };

            await resource.doExport(resourceDict, '/abs/app.yaml', 'test-bucket', '');

            const location = resourceDict.Location as string;
            expect(location.startsWith('https://')).toBe(true);
            expect(location.startsWith('s3://')).toBe(false);
        });

        it('should use the china endpoint suffix for cn regions', async () => {
            vi.mocked(mockS3Service.getRegion).mockReturnValue('cn-north-1');
            const [ResourceClass] = RESOURCE_EXPORTER_MAP.get('AWS::CloudFormation::Stack')!;
            const resource = new ResourceClass(mockS3Service);
            const resourceDict: Record<string, unknown> = { TemplateURL: './nested.yaml' };

            await resource.doExport(resourceDict, '/abs/nested.yaml', 'test-bucket', '');

            expect(resourceDict.TemplateURL).toContain('https://s3.cn-north-1.amazonaws.com.cn/');
        });

        it('should throw when the template path is not a local file', async () => {
            vi.mocked(existsSync).mockReturnValue(false);
            const [ResourceClass] = RESOURCE_EXPORTER_MAP.get('AWS::CloudFormation::Stack')!;
            const resource = new ResourceClass(mockS3Service);
            const resourceDict: Record<string, unknown> = { TemplateURL: './missing.yaml' };

            await expect(resource.doExport(resourceDict, '/abs/missing.yaml', 'test-bucket', '')).rejects.toThrow(
                'Invalid template path',
            );
        });
    });

    describe('Edge cases', () => {
        it('should handle empty resource property dict', async () => {
            const ResourceClass = RESOURCES_EXPORT_LIST[0];
            const resource = new ResourceClass(mockS3Service, 'test-bucket', 'prefix/');

            await resource.export(null as any, './src/handler.js', 'test-bucket', 'prefix/');

            expect(mockS3Service.putObjectFromFile).not.toHaveBeenCalled();
        });

        it('should handle archive files correctly', async () => {
            vi.mocked(existsSync).mockReturnValue(true);
            vi.mocked(statSync).mockReturnValue({ isFile: () => true, isDirectory: () => false } as any);

            const ResourceClass = RESOURCES_EXPORT_LIST[0];
            const resource = new ResourceClass(mockS3Service, 'test-bucket', 'prefix/');
            const resourceDict = { [resource.propertyName]: 'local-path' };

            await resource.export(resourceDict, './code.zip', 'test-bucket', 'prefix/');

            expect(mockS3Service.putObjectFromFile).toHaveBeenCalled();
        });

        it('should handle non-archive files with forceZip', async () => {
            vi.mocked(existsSync).mockReturnValue(true);
            vi.mocked(statSync).mockReturnValue({ isFile: () => true, isDirectory: () => false } as any);
            vi.mocked(copyFileSync).mockImplementation(() => {});
            vi.mocked(rmSync).mockImplementation(() => {});

            // Find a resource with forceZip = true (like ServerlessFunctionResource)
            const ResourceClass = RESOURCES_EXPORT_LIST.find((R) => {
                const resource = new R(mockS3Service, 'test-bucket', 'prefix/');
                return resource.resourceType === 'AWS::Serverless::Function';
            })!;

            const resource = new ResourceClass(mockS3Service, 'test-bucket', 'prefix/');
            const resourceDict = { [resource.propertyName]: 'local-path' };

            // Test with non-archive file that should be zipped due to forceZip
            await resource.export(resourceDict, './handler.js', 'test-bucket', 'prefix/');

            expect(vi.mocked(copyFileSync)).toHaveBeenCalled();
            expect(mockS3Service.putObjectFromFile).toHaveBeenCalled();
        });

        it('should handle directory zipping', async () => {
            vi.mocked(existsSync).mockReturnValue(true);
            vi.mocked(statSync).mockReturnValue({ isFile: () => false, isDirectory: () => true } as any);

            const ResourceClass = RESOURCES_EXPORT_LIST[0];
            const resource = new ResourceClass(mockS3Service, 'test-bucket', 'prefix/');
            const resourceDict = { [resource.propertyName]: 'local-path' };

            await resource.export(resourceDict, './src/folder', 'test-bucket', 'prefix/');

            expect(mockS3Service.putObjectFromFile).toHaveBeenCalled();
        });
    });
});
