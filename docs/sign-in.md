# Browser sign-in: the contract with the app

The app's side lives in `api/Cli` and `app/Http/Controllers/CliSignIn` in `app.eufaturo.pt`, and in `src/CliSignIn` in the framework. Change both sides together.

It follows the OAuth device flow (RFC 8628), as `gh auth login` does, but hands out one of our API keys. The three endpoints live on the API domain, outside `/v1`, so they stay out of the public spec. They take and return plain JSON.

## The flow

1. `eufaturo auth` asks for a code, shows it and opens the browser.
2. The person signs in to the app, checks that the code matches, picks a company and approves.
3. The CLI has been asking for the result meanwhile. Once approved, it receives an API key for that company and stores it in `~/.config/eufaturo/config.json`, readable only by that user.

A key's environment comes from its company (a sandbox is a company of its own), so choosing the company also chooses the environment.

## `POST /cli/device-codes`

No authentication, throttled per IP. The body has `client_name`, the computer's name, which goes into the key's name. It comes from an unknown caller, so the app cleans it instead of refusing it: invisible characters are removed, anything but letters, digits, dots, dashes and underscores becomes a dash, and it is cut at 60 characters. With nothing left, it is `computer`.

Answers `201`:

```json
{
    "device_code": "a long random secret",
    "user_code": "WDJB-MJHT",
    "verification_uri": "https://app.eufaturo.pt/cli/sign-in",
    "verification_uri_complete": "https://app.eufaturo.pt/cli/sign-in?code=WDJB-MJHT",
    "expires_in": 600,
    "interval": 5
}
```

## `POST /cli/device-codes/token`

No authentication, throttled. The body has `device_code`. The CLI asks every `interval` seconds.

Until there is a key, it answers `400` with `{"error": "..."}`:

- `authorization_pending`: not approved yet.
- `slow_down`: asked too often. The CLI adds 5 seconds to its interval.
- `access_denied`: the person refused, lost the access they approved with, or got a new password or was signed out everywhere before the key was collected.
- `expired_token`: the code is unknown, expired or already used.

Once approved, it answers `200`, one time only:

```json
{
    "api_key": "ek_live_...",
    "expires_at": "2027-03-22T23:59:59+00:00",
    "company": { "id": "the company's public_id", "name": "Padaria Central" },
    "environment": "live"
}
```

`expires_at` is `null` for a key that never expires. `environment` is `live` or `test`. A sandbox's name follows its company's: `Padaria Central (Training)`.

The app marks the key as a `cli` one, which the key itself doesn't show, and emails the person each time one is collected.

## When a key stops working

Besides expiring or being deleted in the app, a person's CLI keys are deleted in all their companies when they get a new password or are signed out everywhere. Keys created in Settings stay. The API then answers `401`, and the CLI says to run `eufaturo auth` again.

## `DELETE /cli/api-key`

Authenticated with the key itself, which it deletes, even when the plan no longer includes API access. Answers `204`. `eufaturo auth:logout` calls it; if it fails, the CLI still forgets the key and tells the person to delete it in the app. `eufaturo auth` also calls it with the key a new sign-in to the same company replaces, once the new one is stored.

## The approval page

- Needs a signed-in person, and shows the code to compare with the terminal. Opening the link must never approve anything by itself.
- Says which computer is asking, when the sign-in was started and from which address, and that approving gives it access to the company's data.
- Offers only companies where the person has `CompanyManageApiKeys` and the plan includes API access.
- Offers the company's sandboxes too, and only those to someone kept to the sandboxes.
- Lists what the person can grant, all ticked, and they can untick any.
- Expires the key after 90 days unless they choose otherwise, with the same choices as in Settings > API Keys.
- Has both Approve and Refuse. Approving asks for the password, as creating a key in Settings does.

## Security

- Store only a hash of `device_code`.
- Create the key when the CLI collects it, not on approval, so its plain text is never stored. Check the person's permissions again at that moment.
- Claim a sign-in before creating its key, so two requests cannot both receive one.
- Limit attempts at guessing a `user_code`.
- Permissions go through `ApiKeyPermissionCeiling`, as for keys created in Settings.
