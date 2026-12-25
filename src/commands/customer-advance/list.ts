import { cli, listFlags } from "@laravel/baton/oclif";
import { Args } from "@oclif/core";
import { companyFlag } from "../../core/command.js";
import { ResourceCommand } from "../../core/resource-command.js";
import { advanceColumns, advancesOf } from "../../resources/advances.js";
import { customers } from "../../resources/customers.js";

export default class CustomerAdvanceList extends ResourceCommand {
  static override description =
    "List the advances a customer paid that an invoice can still deduct";

  static override examples = cli(
    "customer-advance:list",
    'customer-advance:list "My Customer" --json',
  );

  static override args = {
    customer: Args.string({ description: "The customer, by ID or name" }),
  };

  static override flags = { ...companyFlag, ...listFlags };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CustomerAdvanceList);
    const ui = this.open("Customer Advances", flags);
    const api = this.records(ui, flags.company);
    const customer =
      args.customer === undefined
        ? (await this.pick(ui, api, customers, customers.path)).id
        : await this.idOf(ui, api, customers, customers.path, args.customer);

    await this.browse(
      ui,
      async () => {
        const items = await advancesOf(api, customer);

        return { items, last: true, total: items.length };
      },
      {
        label: "Advance",
        fetching: "Fetching advances...",
        empty: "No advances left to deduct.",
        id: ({ id }) => id,
        columns: advanceColumns,
      },
    );
  }
}
