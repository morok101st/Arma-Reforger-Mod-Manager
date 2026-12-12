# OIDC group mapping

Group mapping lets an identity provider manage who belongs to an ARMM group. Modset owners and ARMM administrators still decide which groups get **Read** or **Write** access to each modset. Mapping is optional and available in source builds containing this feature. The published 1.1.1 images do not include it.

## Set up ARMM

1. Configure [OIDC login](../README.md#optional-oidc-login).
2. In **Administration → Groups**, create or identify the destination group. In the modset's access settings, grant that group **Read** or **Write** as needed.
3. Set `OIDC_GROUP_MAPPING` in the local `.env` and recreate the backend container. If using a custom Compose file, pass this variable into the backend environment as shown in the [Compose example](../docker-compose.example.yml).

```dotenv
OIDC_GROUP_MAPPING='{"ARMM Dev Freeplay":"Freeplay"}'
```

The left value is the exact identity-provider group name, and the right value is the exact name of an existing ARMM group. Names are case-sensitive. You can list multiple mappings in the same JSON object. Different provider groups can point to the same ARMM group. The default `{}` disables mapping.

## Set up Authentik

1. Under **Applications → Providers**, open the OAuth2/OIDC provider used by ARMM. Under **Advanced protocol settings**, select the built-in **OpenID 'profile'** scope mapping and enable **Include claims in ID token**.
2. Keep `profile` in ARMM's requested scopes. The default is `openid email profile`. The built-in mapping emits the user's group names as a `groups` array.
3. Under **Directory → Groups**, add the test user to the provider group named in the mapping. If you also use an Authentik application policy binding, check that it admits the test user. The application binding controls whether the user can sign in. ARMM modset grants control what they can do after sign-in.

To inspect the built-in mapping, open **Customization → Property Mappings** and turn off **Hide managed mappings**. See [Authentik's scope mapping documentation](https://docs.goauthentik.io/add-secure-apps/providers/property-mappings/).

## Verify and troubleshoot

- Sign out of ARMM and sign back in through OIDC. In **Administration → Groups**, open the destination group and look for the **OIDC** label beside the user. The membership checkbox shows the separate manual assignment. Confirm the expected access while signed in as the test user.
- To test revocation, remove the provider group membership and sign in again using an account that can still access the application. An empty `groups` array removes the user's OIDC memberships. Manual memberships continue to apply.
- If sign-in fails with a group mapping error, check that the verified ID token contains a `groups` array of strings and that every destination group exists. Check spelling and case on both sides.
- Group changes are applied at the next successful OIDC sign-in. For immediate account-wide revocation, disable the user in ARMM. Admin roles remain managed in ARMM.
