/**
 * AWS access for the site pipeline's publish steps. The port of aws.py.
 *
 * The publish steps run in the toolchain account and assume one role per stage, `docs/docs-publisher`, which can write
 * every site. Each run narrows it with a session policy to its own site: `sites/<slug>/` in the docs bucket and
 * `docs/<slug>/` in OrcaSonar's ingest bucket. A bug or a malicious build can therefore reach no other site, even
 * though the role could.
 *
 * Bucket names are never configured: the publish step reads them from SSM in the stage account after assuming the role.
 */
import { S3Client } from '@aws-sdk/client-s3';
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { AssumeRoleCommand, STSClient } from '@aws-sdk/client-sts';

import { DocsError } from '../lib/errors.ts';
import { slugProblem } from '../lib/slug.ts';

export const DOCS_CONTENT_BUCKET_PARAMETER = '/docs/content-bucket-name';
export const ORCASONAR_INGEST_BUCKET_PARAMETER = '/orcasonar/ingest-bucket-name';

// Session names show up in CloudTrail; the slug says which site a write was for.
const SESSION_NAME_LIMIT = 64;

export function requireSlug(slug: string): void {
  const problem = slugProblem(slug);
  if (problem) throw new DocsError(problem);
}

/** The most a publish of `slug` may do with the role, whatever the role itself allows. */
export function sessionPolicy(slug: string, partition = 'aws') {
  requireSlug(slug);
  const prefixes = [`sites/${slug}/`, `docs/${slug}/`];
  return {
    Version: '2012-10-17',
    Statement: [
      {
        Effect: 'Allow',
        Action: 's3:ListBucket',
        Resource: '*',
        Condition: { StringLike: { 's3:prefix': prefixes.map((prefix) => `${prefix}*`) } },
      },
      {
        Effect: 'Allow',
        Action: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'],
        Resource: prefixes.map((prefix) => `arn:${partition}:s3:::*/${prefix}*`),
      },
      { Effect: 'Allow', Action: 'ssm:GetParameter', Resource: '*' },
      {
        // OrcaSonar's bucket encrypts with its own key, and its key policy names docs-publisher.
        Effect: 'Allow',
        Action: ['kms:GenerateDataKey', 'kms:Decrypt'],
        Resource: '*',
        Condition: { StringLike: { 'kms:ViaService': 's3.*.amazonaws.com' } },
      },
    ],
  };
}

export interface Clients {
  s3: S3Client;
  ssm: SSMClient;
}

/** S3 and SSM clients as `roleArn`, narrowed to `slug`. */
export async function publisherClients(roleArn: string, slug: string, sts: STSClient = new STSClient({})): Promise<Clients> {
  const parts = roleArn.split(':');
  const partition = parts.length >= 6 ? parts[1] : '';
  if (!roleArn.startsWith('arn:') || !partition) throw new DocsError(`'${roleArn}' is not a role ARN`);
  const { Credentials: credentials } = await sts.send(
    new AssumeRoleCommand({
      RoleArn: roleArn,
      RoleSessionName: `docs-publish-${slug}`.slice(0, SESSION_NAME_LIMIT),
      Policy: JSON.stringify(sessionPolicy(slug, partition)),
      DurationSeconds: 3600,
    }),
  );
  if (!credentials?.AccessKeyId || !credentials.SecretAccessKey || !credentials.SessionToken) {
    throw new DocsError(`assuming ${roleArn} gave no credentials`);
  }
  const options = {
    credentials: {
      accessKeyId: credentials.AccessKeyId,
      secretAccessKey: credentials.SecretAccessKey,
      sessionToken: credentials.SessionToken,
    },
  };
  return { s3: new S3Client(options), ssm: new SSMClient(options) };
}

/** An SSM parameter's value, or undefined when it does not exist. */
export async function parameter(ssm: Pick<SSMClient, 'send'>, name: string): Promise<string | undefined> {
  try {
    const { Parameter } = await ssm.send(new GetParameterCommand({ Name: name }));
    return Parameter?.Value;
  } catch (error) {
    if ((error as { name?: string }).name === 'ParameterNotFound') return undefined;
    throw error;
  }
}
