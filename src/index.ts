import { BaseHelp, Completions, commandNotFound } from "@laravel/baton/oclif";
import AuthLogout from "./commands/auth/logout.js";
import AuthStatus from "./commands/auth/status.js";
import AuthSwitch from "./commands/auth/switch.js";
import Auth from "./commands/auth.js";
import CustomerList from "./commands/customer/list.js";

export const COMMANDS = {
  auth: Auth,
  "auth:logout": AuthLogout,
  "auth:status": AuthStatus,
  "auth:switch": AuthSwitch,
  completions: Completions,
  "customer:list": CustomerList,
};

export const HELP = BaseHelp;

export const COMMAND_NOT_FOUND = commandNotFound;
