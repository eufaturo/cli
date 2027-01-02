import { Completions } from "@laravel/baton/oclif";
import type { Command } from "@oclif/core";
import AuthLogout from "./commands/auth/logout.js";
import AuthStatus from "./commands/auth/status.js";
import AuthSwitch from "./commands/auth/switch.js";
import Auth from "./commands/auth.js";
import ConfigHost from "./commands/config/host.js";
import CustomerAdvanceCreate from "./commands/customer-advance/create.js";
import CustomerAdvanceList from "./commands/customer-advance/list.js";
import DocumentCancel from "./commands/document/cancel.js";
import DocumentCreate from "./commands/document/create.js";
import DocumentDownload from "./commands/document/download.js";
import DocumentFinalize from "./commands/document/finalize.js";
import { noteCommand } from "./commands/document/note.js";
import DocumentPay from "./commands/document/pay.js";
import DocumentRelated from "./commands/document/related.js";
import ProductDeposit from "./commands/product/deposit.js";
import ProductPrice from "./commands/product/price.js";
import ProductRemovePrice from "./commands/product/remove-price.js";
import ProductOptionCreate from "./commands/product-option/create.js";
import ProductOptionDelete from "./commands/product-option/delete.js";
import ProductOptionList from "./commands/product-option/list.js";
import ProductOptionUpdate from "./commands/product-option/update.js";
import ProductOptionValueDelete from "./commands/product-option-value/delete.js";
import ProductOptionValueUpdate from "./commands/product-option-value/update.js";
import {
  actionCommand,
  createCommand,
  deleteCommand,
  getCommand,
  listCommand,
  removeCommand,
  restoreCommand,
  updateCommand,
} from "./commands/resource/index.js";
import SelfUpdate from "./commands/self-update.js";
import SkillsInstall from "./commands/skills/install.js";
import StockAdjust from "./commands/stock/adjust.js";
import StockBalance from "./commands/stock/balance.js";
import StockList from "./commands/stock/list.js";
import { StockAdd, StockRemove } from "./commands/stock/move.js";
import StockTransfer from "./commands/stock/transfer.js";
import type { Resource } from "./core/resource.js";
import { Help, shortNames } from "./core/short-names.js";
import { customerAddresses, customers } from "./resources/customers.js";
import {
  documents,
  failedInvoice,
  recurringInvoices,
} from "./resources/documents.js";
import { products } from "./resources/products.js";
import {
  brands,
  categories,
  currencies,
  paymentConditions,
  paymentMethods,
  priceGroups,
  sequences,
  shippingMethods,
  suppliers,
  taxes,
  units,
  vehicles,
  warehouses,
} from "./resources/settings.js";
import { productVariants } from "./resources/variants.js";

type Commands = Record<string, Command.Class>;

const readable = (resource: Resource): Commands => ({
  [`${resource.topic}:list`]: listCommand(resource),
  [`${resource.topic}:get`]: getCommand(resource),
});

const editable = (resource: Resource): Commands => ({
  ...readable(resource),
  [`${resource.topic}:create`]: createCommand(resource),
  [`${resource.topic}:update`]: updateCommand(resource),
  [`${resource.topic}:delete`]: deleteCommand(resource),
});

const restorable = (resource: Resource): Commands => ({
  ...editable(resource),
  [`${resource.topic}:restore`]: restoreCommand(resource),
});

export const COMMANDS: Commands = {
  auth: Auth,
  "auth:logout": AuthLogout,
  "auth:status": AuthStatus,
  "auth:switch": AuthSwitch,
  "config:host": ConfigHost,
  completions: Completions,
  "skills:install": SkillsInstall,
  "self-update": SelfUpdate,

  ...restorable(customers),
  "customer:list": listCommand(customers, [
    {
      flag: "final-consumer",
      description: "Only the final consumer, or everyone but",
      query: "filter[is_final_consumer]",
    },
  ]),
  ...restorable(customerAddresses),
  "customer-advance:list": CustomerAdvanceList,
  "customer-advance:create": CustomerAdvanceCreate,

  ...readable(products),
  "product:create": createCommand(products),
  "product:update": updateCommand(products),
  "product:price": ProductPrice,
  "product:deposit": ProductDeposit,
  "product:remove-price": ProductRemovePrice,
  "product:activate": actionCommand(products, {
    verb: "activate",
    done: "activated",
    description: "Put a draft product on sale",
  }),
  "product:archive": actionCommand(products, {
    verb: "archive",
    done: "archived",
    description: "Archive a product, which takes it off sale",
    confirm: true,
  }),
  "product:unarchive": actionCommand(products, {
    verb: "unarchive",
    done: "unarchived",
    description: "Put an archived product back on sale",
    byIdOnly: true,
  }),
  ...editable(productVariants),
  "product-variant:list": listCommand(productVariants, [
    {
      flag: "archived",
      description: "Only archived variants, which are left out otherwise",
      query: "filter[archived]",
    },
  ]),
  "product-variant:delete": removeCommand(productVariants),
  "product-variant:unarchive": actionCommand(productVariants, {
    verb: "unarchive",
    done: "unarchived",
    description: "Bring back an archived product variant",
    byIdOnly: true,
  }),
  "product-option:list": ProductOptionList,
  "product-option:create": ProductOptionCreate,
  "product-option:update": ProductOptionUpdate,
  "product-option:delete": ProductOptionDelete,
  "product-option-value:update": ProductOptionValueUpdate,
  "product-option-value:delete": ProductOptionValueDelete,
  "stock:list": StockList,
  "stock:balance": StockBalance,
  "stock:add": StockAdd,
  "stock:remove": StockRemove,
  "stock:transfer": StockTransfer,
  "stock:adjust": StockAdjust,

  "document:list": listCommand(
    documents,
    [
      {
        flag: "type",
        description: "Only documents of this type. Repeatable",
        query: "types[]",
        options: [
          "invoice",
          "simplified_invoice",
          "invoice_receipt",
          "credit_note",
          "debit_note",
          "proforma",
          "quote",
          "order",
          "transport",
          "shipping",
          "devolution",
          "consignment",
          "own_assets",
          "receipt",
          "cash_vat_receipt",
        ],
      },
      {
        flag: "status",
        description: "Only documents with this status. Repeatable",
        query: "statuses[]",
        options: ["draft", "final", "settled", "cancelled", "deleted"],
      },
      {
        flag: "recovered",
        description: "Only documents issued outside the program, or none",
        query: "recovered",
      },
    ],
    { query: { include: "counterparty" } },
  ),
  "document:get": getCommand(documents),
  "document:create": DocumentCreate,
  "document:finalize": DocumentFinalize,
  "document:pay": DocumentPay,
  "document:credit-note": noteCommand("credit"),
  "document:debit-note": noteCommand("debit"),
  "document:cancel": DocumentCancel,
  "document:download": DocumentDownload,
  "document:related": DocumentRelated,
  "document:update": updateCommand({ ...documents, data: true }),
  "document:delete": deleteCommand(documents),
  "document:restore": restoreCommand(documents),

  ...editable(recurringInvoices),
  "recurring-invoice:list": listCommand(recurringInvoices, [
    {
      flag: "status",
      description: "Only recurring invoices with this status. Repeatable",
      query: "statuses[]",
      options: ["draft", "active", "paused", "ended"],
    },
  ]),
  "recurring-invoice:start": actionCommand(recurringInvoices, {
    verb: "start",
    done: "started",
    description: "Start a recurring invoice",
    confirm: true,
  }),
  "recurring-invoice:pause": actionCommand(recurringInvoices, {
    verb: "pause",
    done: "paused",
    description: "Pause a recurring invoice",
    choice: failedInvoice,
  }),
  "recurring-invoice:resume": actionCommand(recurringInvoices, {
    verb: "resume",
    done: "resumed",
    description: "Resume a paused recurring invoice",
    choice: failedInvoice,
    confirm: true,
  }),
  "recurring-invoice:end": actionCommand(recurringInvoices, {
    verb: "end",
    done: "ended",
    description: "End a recurring invoice for good",
    choice: failedInvoice,
    confirm: true,
  }),

  ...editable(sequences),
  "sequence:list": listCommand(sequences, [
    {
      flag: "kind",
      description: "Only sequences of this kind",
      query: "kind",
      options: ["normal", "recovery"],
      single: true,
    },
  ]),
  ...restorable(paymentMethods),
  ...restorable(paymentConditions),
  ...restorable(priceGroups),
  ...restorable(shippingMethods),
  ...restorable(brands),
  ...restorable(categories),
  ...restorable(suppliers),
  ...restorable(vehicles),
  ...restorable(warehouses),
  ...readable(currencies),
  ...readable(taxes),
  ...readable(units),
};

export const HELP = Help;

export const COMMAND_NOT_FOUND = shortNames;
