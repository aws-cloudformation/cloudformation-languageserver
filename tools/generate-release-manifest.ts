#!/usr/bin/env node
import { execSync } from 'child_process';
import { writeFileSync } from 'fs';
import { rcompare } from 'semver';

type GHRelease = {
    tag_name: string;
    assets: {
        name: string;
        url: string;
        size: number;
        digest?: string;
    }[];
};

type TargetContent = {
    filename: string;
    url: string;
    hashes: string[];
    bytes: number;
};

type Target = {
    platform: string;
    arch: string;
    nodejs?: string;
    contents: TargetContent[];
};

type Version = {
    serverVersion: string;
    tag: string;
    latest: boolean;
    isDelisted: boolean;
    targets: Target[];
};

const ENVIRONMENTS = ['alpha', 'beta', 'prod'];

const DELISTED_VERSIONS = new Set(
    [
        '1.0.0',
        '1.1.0',
        '1.2.0',
        '1.3.0',
        '1.3.1',
        '1.4.0',
        '1.5.0',
        '1.6.0',
        '1.7.0',
        '1.8.0',
        '1.9.0',
        '1.10.0',
        '1.12.0',
        '1.14.0',
    ].flatMap((v) => {
        return [`v${v}`, `v${v}-beta`, `v${v}-alpha`];
    }),
);

function getEnvFromTag(tag: string): string {
    for (const env of ENVIRONMENTS) {
        if (tag.includes(`-${env}`)) return env;
    }
    return 'prod';
}

function fetchReleases(): GHRelease[] {
    const output = execSync(
        'gh release list --repo aws-cloudformation/cloudformation-languageserver --limit 100 --json tagName',
        { encoding: 'utf8' },
    );
    const releases = JSON.parse(output);

    return releases.map((r: any): GHRelease => {
        const assetsOutput = execSync(
            `gh api repos/aws-cloudformation/cloudformation-languageserver/releases/tags/${r.tagName}`,
            { encoding: 'utf8' },
        );
        const assetsData = JSON.parse(assetsOutput);

        return {
            tag_name: r.tagName,
            assets: assetsData.assets.map((a: any) => ({
                name: a.name,
                url: a.browser_download_url,
                size: a.size,
                digest: a.digest,
            })),
        };
    });
}

// eslint-disable-next-line unicorn/no-exports-in-scripts
export function parseTarget(filename: string): { platform: string; arch: string; nodejs?: string } | null {
    // eslint-disable-next-line security/detect-unsafe-regex
    const match = filename.match(/^cloudformation-languageserver-(.*)-(.*)-(x64|arm64)(?:-node(\d+))?\.zip$/);
    return match ? { platform: match[2], arch: match[3], nodejs: match[4] } : null;
}

function generateManifest() {
    const releases = fetchReleases();
    const envReleases: Record<string, GHRelease[]> = {};

    for (const release of releases) {
        if (DELISTED_VERSIONS.has(release.tag_name)) {
            continue;
        }

        const env = getEnvFromTag(release.tag_name);
        if (env) {
            envReleases[env] = envReleases[env] || [];
            envReleases[env].push(release);
        }
    }

    for (const env of ENVIRONMENTS) {
        if (envReleases[env]) {
            envReleases[env].sort((a, b) => rcompare(a.tag_name, b.tag_name));
        }
    }

    const manifest: Record<string, any> = {
        manifestSchemaVersion: '1.0',
        artifactId: 'aws-cloudformation-languageserver',
        artifactDescription: 'AWS CloudFormation Language Server',
        isManifestDeprecated: false,
    };

    for (const env of ENVIRONMENTS) {
        const envVersions = envReleases[env] || [];
        const versions: Version[] = [];

        for (const [i, release] of envVersions.entries()) {
            const targets: Target[] = [];
            const targetMap = new Map<string, Target>();

            for (const asset of release.assets) {
                const target = parseTarget(asset.name);
                if (!target) continue;

                const key = `${target.platform}-${target.arch}-${target.nodejs ?? 'unknown'}`;
                if (!targetMap.has(key)) {
                    targetMap.set(key, { ...target, contents: [] });
                }

                targetMap.get(key)!.contents.push({
                    filename: asset.name,
                    url: asset.url,
                    hashes: [], // TODO: ToolKit uses sha384, while Github uses SHA256
                    bytes: asset.size,
                });
            }

            for (const target of targetMap.values()) {
                targets.push(target);
                if (target.platform === 'win32') {
                    targets.push({ ...target, platform: 'windows' });
                }
            }

            versions.push({
                serverVersion: release.tag_name.replace('v', ''),
                tag: release.tag_name,
                latest: i === 0,
                isDelisted: false,
                targets,
            });
        }

        manifest[env] = versions;
    }

    writeFileSync('assets/release-manifest.json', JSON.stringify(manifest, null, 2));
    console.log('Manifest generated: assets/release-manifest.json');
}

if (require.main === module) {
    generateManifest();
}
