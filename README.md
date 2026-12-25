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

## Documentation

You'll find the full guide at [docs.eufaturo.pt](https://docs.eufaturo.pt/en/developers/cli), including every command and how to use the CLI in scripts, in CI and with coding agents.

## Contributing

Run a command from the source with `pnpm dev`, and every check with `pnpm verify`:

```sh
pnpm dev customer:list
pnpm verify
```

The API types in `src/api/schema.ts` are generated from Eufaturo's published OpenAPI spec. `pnpm verify` pulls the spec once a day, keeps it in `.cache`, and says when the types are behind. To update them, run `pnpm api:generate`.

## License

The Eufaturo CLI is open source, under the [MIT license](LICENSE).
