# Eufaturo CLI

## Introduction

The Eufaturo CLI lets you work with your [Eufaturo](https://eufaturo.pt) companies from the terminal. It is made for people, scripts and coding agents alike.

## Installation

The Eufaturo CLI requires Node.js 22 or greater and [pnpm](https://pnpm.io). Install it from this repository:

```sh
git clone https://github.com/eufaturo/cli.git eufaturo-cli
cd eufaturo-cli
pnpm install
pnpm build
npm install -g .
```

## Getting Started

Sign in with the `auth` command. It opens your browser, where you choose a company and what the CLI may do in it, and stores an API key for that company in `~/.config/eufaturo/config.json`:

```sh
eufaturo auth
```

Then list your customers:

```sh
eufaturo customer:list
```

To see every command, run `eufaturo --help`. For the options of one command, run `eufaturo <command> --help`.

### Working With Several Companies

Run `eufaturo auth` once for each company or sandbox. The `auth:switch` command chooses the one that commands use:

```sh
eufaturo auth:switch "My Company"
```

To use another company for a single command, pass `--company`:

```sh
eufaturo customer:list --company="My Company"
```

The `auth:status` command shows the companies you are signed in to, and `auth:logout` signs out of one and deletes its key.

### Shell Completions

The `completions` command installs completions for your shell:

```sh
eufaturo completions
```

## CI and Coding Agents

In CI, under a coding agent, without a terminal or with the `-n` / `--no-interaction` flag, commands print JSON and never ask questions. The `--json` flag prints JSON anywhere.

Provide an API key, created in Settings > API Keys, in the `EUFATURO_API_KEY` environment variable. It is used ahead of any stored key and is never written to disk:

```sh
export EUFATURO_API_KEY=your-api-key

eufaturo customer:list -n
```

### Reading Output

The `--fields` option keeps only the fields you name, with dots for nested ones:

```sh
eufaturo customer:list --json --fields=id,attributes.name
```

Sensitive values are masked unless you pass `--show-sensitive`. Errors and warnings go to stderr as JSON. Lists stop at `--limit` and warn on stderr when there is more; `--limit=0` fetches everything.

### Exit Codes

| Code  | Meaning                                             |
| ----- | --------------------------------------------------- |
| `0`   | Success                                             |
| `1`   | Failure                                             |
| `2`   | Invalid usage                                       |
| `4`   | Authentication required                             |
| `5`   | The API rejected the input; stderr names the fields |
| `127` | Unknown command                                     |
| `130` | Interrupted                                         |

## Contributing

Run a command from the source with `pnpm dev`, and every check with `pnpm verify`:

```sh
pnpm dev customer:list
pnpm verify
```

The API types in `src/api/schema.ts` are generated from the spec in `openapi`. To update them, run `pnpm api:fetch` and then `pnpm api:generate`.
