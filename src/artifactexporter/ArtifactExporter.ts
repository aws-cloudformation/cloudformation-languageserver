import { resolve, dirname, isAbsolute } from 'path';
import { fileURLToPath } from 'url';
import { TopLevelSection } from '../context/CloudFormationEnums';
import { normalizeIntrinsicFunctionAndCondition } from '../context/semantic/Intrinsics';
import { DocumentType } from '../document/Document';
import { parseDocumentContent } from '../document/DocumentUtils';
import { S3Service } from '../services/S3Service';
import { Artifact } from '../stacks/actions/StackActionRequestType';
import { Measure } from '../telemetry/TelemetryDecorator';
import { isS3Url, Resource, RESOURCE_EXPORTER_MAP } from './ResourceExporters';

export type ArtifactWithProperty = {
    resourceType: string;
    resourcePropertyDict: Record<string, unknown>;
    exporter: Resource;
    localFilePath: string;
};

// Remote URLs and dynamic references (e.g. {{resolve:ssm:/script/location}}) are not local paths
function isLocalPath(value: string): boolean {
    const lowercaseValue = value.toLowerCase();
    return (
        value.trim().length > 0 &&
        !isS3Url(value) &&
        !lowercaseValue.startsWith('http://') &&
        !lowercaseValue.startsWith('https://') &&
        !value.startsWith('{{resolve:')
    );
}

export class ArtifactExporter {
    private readonly templateDict: unknown;

    constructor(
        private readonly s3Service: S3Service,
        private readonly templateType: DocumentType,
        private readonly templateUri: string,
        templateContent: string,
    ) {
        this.templateDict = parseDocumentContent(templateUri, templateContent);
    }

    private getResourceMapWithArtifact(): Record<string, ArtifactWithProperty[]> {
        const artifactMap: Record<string, ArtifactWithProperty[]> = {};

        if (
            this.templateDict === undefined ||
            this.templateDict === null ||
            typeof this.templateDict !== 'object' ||
            !(TopLevelSection.Resources in this.templateDict)
        ) {
            return artifactMap;
        }

        const template = this.templateDict as Record<string, unknown>;
        const resources = template[TopLevelSection.Resources];

        if (!resources || typeof resources !== 'object') {
            return artifactMap;
        }

        const resourcesDict = resources as Record<string, unknown>;

        for (const resourceObj of Object.values(resourcesDict)) {
            if (!resourceObj || typeof resourceObj !== 'object') continue;

            const resource = resourceObj as Record<string, unknown>;
            const resourceType = resource.Type as string;

            // A resource type can have more than one property that references an artifact
            const exporterClasses = RESOURCE_EXPORTER_MAP.get(resourceType);
            if (!exporterClasses) continue;

            const properties = resource.Properties as Record<string, unknown> | undefined;
            if (properties) {
                for (const ExporterClass of exporterClasses) {
                    const exporter = new ExporterClass(this.s3Service);
                    const localFilePath = exporter.getPropertyValue(properties);

                    // Only local paths are artifacts, other locations don't need to be uploaded
                    if (typeof localFilePath === 'string' && isLocalPath(localFilePath)) {
                        if (!artifactMap[resourceType]) {
                            artifactMap[resourceType] = [];
                        }
                        artifactMap[resourceType].push({
                            resourceType,
                            resourcePropertyDict: properties,
                            exporter,
                            localFilePath,
                        });
                    }
                }
            }
        }

        return artifactMap;
    }

    @Measure({ name: 'getTemplateArtifacts' })
    getTemplateArtifacts(): Artifact[] {
        const artifactMap = this.getResourceMapWithArtifact();
        const result: Artifact[] = [];

        for (const [resourceType, artifacts] of Object.entries(artifactMap)) {
            for (const artifact of artifacts) {
                result.push({
                    resourceType,
                    filePath: artifact.localFilePath,
                });
            }
        }

        return result;
    }

    private convertIntrinsicFunctionKeys(obj: unknown): unknown {
        if (obj === null || obj === undefined || typeof obj !== 'object') {
            return obj;
        }

        if (Array.isArray(obj)) {
            return obj.map((item) => this.convertIntrinsicFunctionKeys(item));
        }

        const result: Record<string, unknown> = {};
        const objDict = obj as Record<string, unknown>;

        for (const [key, value] of Object.entries(objDict)) {
            const newKey = normalizeIntrinsicFunctionAndCondition(key);
            result[newKey] = this.convertIntrinsicFunctionKeys(value);
        }

        return result;
    }

    @Measure({ name: 'exportArtifact' })
    async export(bucketName: string, s3KeyPrefix: string = ''): Promise<unknown> {
        if (
            this.templateDict === undefined ||
            this.templateDict === null ||
            typeof this.templateDict !== 'object' ||
            !(TopLevelSection.Resources in this.templateDict)
        ) {
            return this.templateDict;
        }

        await this.exportResources(bucketName, s3KeyPrefix);
        return this.templateType === DocumentType.YAML
            ? this.convertIntrinsicFunctionKeys(this.templateDict)
            : this.templateDict;
    }

    private async exportResources(bucketName: string, s3KeyPrefix: string): Promise<void> {
        const artifactMap = this.getResourceMapWithArtifact();

        for (const artifacts of Object.values(artifactMap)) {
            for (const artifact of artifacts) {
                const templateUri = this.templateUri;
                const templatePath = templateUri.startsWith('file:') ? fileURLToPath(templateUri) : templateUri;
                const templateDir = dirname(templatePath);
                const artifactAbsPath = isAbsolute(artifact.localFilePath)
                    ? artifact.localFilePath
                    : resolve(templateDir, artifact.localFilePath);
                await artifact.exporter.export(artifact.resourcePropertyDict, artifactAbsPath, bucketName, s3KeyPrefix);
            }
        }
    }
}
