# Sign-in at id.limulus.net

A Cognito user pool in a CDK app apart from the site's, deployed by hand. People sign in with
a password or a passkey. `projects.ts` lists the projects that use it.

Every command runs in this folder and needs `LIMULUS_DOT_NET_ZONE_ID` and
`LIMULUS_DOT_NET_CERTIFICATE_ARN`. The certificate must be in us-east-1 and cover
`id.limulus.net`. After `aws login`, a CDK CLI that says it cannot resolve the AWS account needs
`eval "$(aws configure export-credentials --format env)"` run first.

```bash
npx cdk diff
```

```bash
npx cdk deploy
```

## Accounts

`UserPoolId` is an output of the stack. These commands need AWS credentials that can manage
the pool.

This makes an account and emails it a temporary password, which lasts one day. The first
sign-in asks for a new one.

```bash
aws cognito-idp admin-create-user --region us-west-2 --user-pool-id <UserPoolId> --username <email> --user-attributes Name=email,Value=<email> Name=email_verified,Value=true
```

To add a passkey, sign in to a project, then open this address in the same browser with the
project's client id and callback address:

`https://id.limulus.net/passkeys/add?client_id=<client id>&redirect_uri=<callback>`

Nobody can reset a password by email, so that a mailbox is not enough to get in. For someone
who has lost theirs, this copies a temporary one to the clipboard:

```bash
P="$(openssl rand -base64 24)aA1!"; aws cognito-idp admin-set-user-password --region us-west-2 --user-pool-id <UserPoolId> --username <email> --no-permanent --password "$P" && printf %s "$P" | pbcopy; unset P
```
