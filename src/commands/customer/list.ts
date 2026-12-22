import type { Page } from "@laravel/baton/core";
import { cli, listFlags } from "@laravel/baton/oclif";
import type { components } from "../../api/schema.js";
import { companyFlag, EufaturoCommand } from "../../core/command.js";

type Customer = components["schemas"]["Customer"];

const PAGE_SIZE = 100;

const text = (customer: Customer, attribute: string): string => {
  const value = customer.attributes[attribute];

  return typeof value === "string" ? value : "";
};

export default class CustomerList extends EufaturoCommand {
  static override description = "List customers";

  static override examples = cli("customer:list", "customer:list --json");

  static override flags = { ...companyFlag, ...listFlags };

  async run(): Promise<void> {
    const { flags } = await this.parse(CustomerList);
    const ui = this.open("Customers", flags);
    const client = this.connect(ui, flags.company);

    const fetchPage = async (page: number): Promise<Page<Customer>> => {
      const { data } = await client.GET("/v1/customers", {
        params: { query: { "page[number]": page, "page[size]": PAGE_SIZE } },
      });

      return {
        items: data?.data ?? [],
        last: page >= (data?.meta?.page?.lastPage ?? 1),
        total: data?.meta?.page?.total ?? null,
      };
    };

    await this.browse(ui, fetchPage, {
      label: "Customer",
      fetching: "Fetching customers...",
      empty: "No customers yet.",
      id: ({ id }) => id,
      columns: {
        headers: ["ID", "Name", "VAT number", "Email"],
        row: (customer) => [
          customer.id,
          text(customer, "name"),
          text(customer, "vat_number"),
          text(customer, "email"),
        ],
      },
    });
  }
}
