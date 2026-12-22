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

Records can be named by their ID or by what you call them, such as a customer's name or VAT number, or a product's code. Left out, you pick from a list:

```sh
eufaturo customer:get "My Customer"
```

### Issuing a Document

The `document:create` command makes a draft, asking for the customer and each line. Finalizing it issues it for good, so it asks first:

```sh
eufaturo document:create
eufaturo document:finalize <id>
eufaturo document:download <id>
```

Once it is issued, `document:pay` records a payment and issues its receipt, and `document:credit-note` drafts a credit note.

### Commands

| Topic                                                                   | Commands                                                                                                                                |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `customer`, `customer-address`                                          | `list`, `get`, `create`, `update`, `delete`, `restore`                                                                                  |
| `product`                                                               | `list`, `get`, `create`, `update`, `activate`, `archive`, `unarchive`                                                                   |
| `document`                                                              | `list`, `get`, `create`, `update`, `delete`, `restore`, `finalize`, `pay`, `credit-note`, `debit-note`, `cancel`, `download`, `related` |
| `recurring-invoice`                                                     | `list`, `get`, `create`, `update`, `delete`, `start`, `pause`, `resume`, `end`                                                          |
| `sequence`                                                              | `list`, `get`, `create`, `update`, `delete`                                                                                             |
| `payment-method`, `payment-condition`, `price-group`, `shipping-method` | `list`, `get`, `create`, `update`, `delete`, `restore`                                                                                  |
| `brand`, `category`, `supplier`, `vehicle`, `warehouse`                 | `list`, `get`, `create`, `update`, `delete`, `restore`                                                                                  |
| `currency`, `tax`, `unit`                                               | `list`, `get`                                                                                                                           |
| `stock`                                                                 | `list`, `balance`, `add`, `remove`, `transfer`, `adjust`                                                                                |

### Managing Stock

The `stock:balance` command shows how much of a product is in each warehouse and store. To change it, add what arrived, remove what left, transfer between two places, or set what you counted:

```sh
eufaturo stock:balance "My Product"
eufaturo stock:add "My Product" --location-id="My Warehouse" --quantity=10
eufaturo stock:remove "My Product" --location-id="My Warehouse" --quantity=2
eufaturo stock:transfer "My Product" --from-location-id="My Warehouse" --to-location-id="My Store" --quantity=4
eufaturo stock:adjust "My Product" --location-id="My Warehouse" --counted-quantity=6
```

For a product with variants, choose one with `--variant`, by its name or SKU. A store where the product has never had stock can only be named by its ID.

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

### Updating

The `self-update` command installs the latest version with the package manager you installed the CLI with, and updates the [agent skills](#agent-skills) you have installed:

```sh
eufaturo self-update
```

At a terminal, the CLI looks for a newer version once a day and tells you when there is one. It never does so in CI, in scripts or under a coding agent.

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
eufaturo customer:list --json --fields=id,name,vat_number.number
```

Sensitive values are masked unless you pass `--show-sensitive`. Errors and warnings go to stderr as JSON. Lists stop at `--limit` and warn on stderr when there is more; `--limit=0` fetches everything.

### Sending JSON

Documents, recurring invoices and shipping methods have more to them than flags can carry. Their `create` and `update` commands take the request as JSON with `--data`, using the API's field names: inline, from a file with `@`, or `-` for stdin. Amounts in it are in cents:

```sh
eufaturo document:create --data=@invoice.json
```

Commands that delete, or that issue something for good, need `--force` when there is nobody to ask.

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

A change that gets no answer is sent again safely, without being made twice. If there is still no answer, the error's `code` is `outcome_unknown`: check whether it went through before running the command again.

### Agent Skills

The `skills:install` command teaches Claude Code, Cursor, Junie, GitHub Copilot and other coding agents to use the CLI:

```sh
eufaturo skills:install
```

The `self-update` command updates them too. If you update the CLI another way, run `eufaturo skills:install --update`. A copy you have changed is kept unless you pass `--force`.

## Contributing

Run a command from the source with `pnpm dev`, and every check with `pnpm verify`:

```sh
pnpm dev customer:list
pnpm verify
```

The API types in `src/api/schema.ts` are generated from Eufaturo's published OpenAPI spec. `pnpm verify` pulls the spec once a day, keeps it in `.cache`, and says when the types are behind. To update them, run `pnpm api:generate`.
