import { RequestHandler } from 'vscode-languageserver';
import { NotificationHandler } from 'vscode-languageserver-protocol';
import { UpdateCredentialsParams, UpdateCredentialsResult } from '../auth/AwsLspAuthTypes';
import { ServerComponents } from '../server/ServerComponents';

// Hook caches are keyed by type name only, so a profile or region change must not serve the
// previous account's hook configurations.
export function iamCredentialsUpdateHandler(
    components: ServerComponents,
): RequestHandler<UpdateCredentialsParams, UpdateCredentialsResult, void> {
    return async (params: UpdateCredentialsParams): Promise<UpdateCredentialsResult> => {
        const success = await components.awsCredentials.handleIamCredentialsUpdate(params);
        components.hooksManager.clearCache();
        return { success };
    };
}

export function iamCredentialsDeleteHandler(components: ServerComponents): NotificationHandler<void> {
    return () => {
        components.awsCredentials.handleIamCredentialsDelete();
        components.hooksManager.clearCache();
    };
}
