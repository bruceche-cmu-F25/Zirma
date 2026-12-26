/** What each of the user's mailboxes is called (docs/design/mail-accounts.md §4.1): the name they gave it in
 * Settings, else one worked out from its address. A worked-out name is never kept, so it follows the mailboxes there
 * are: the first part of what comes after the `@` ("gmail", "school"); the part before the `@` for those that would
 * share a name; the whole address for those that still would.
 *
 * Here, with the protocol, because the home node (a module's tools, a page's snapshot) and a device (Settings, which
 * lists accounts the mail module may not hold) must work out the same name.
 */

/** The names a mailbox can go by, shortest first. */
function candidates(address: string): string[] {
  const at = address.lastIndexOf("@");
  if (at < 1) return [address];
  return [address.slice(at + 1).split(".")[0] || address, address.slice(0, at), address];
}

/** Each address's name. `given`: the user's own names, by address in lower case (the `mailboxes.names` setting). */
export function mailboxNames(addresses: readonly string[], given: Readonly<Record<string, string>> = {}): Map<string, string> {
  const own = (address: string) => given[address.toLowerCase()];
  const step = new Map(addresses.filter((address) => !own(address)).map((address) => [address, 0]));
  const nameOf = (address: string) => own(address) ?? candidates(address)[Math.min(step.get(address)!, candidates(address).length - 1)]!;
  // Two rounds at most: from the domain to the part before the `@`, from there to the whole address.
  for (let round = 0; round < 2; round += 1) {
    const taken = new Map<string, number>();
    for (const address of addresses) taken.set(nameOf(address).toLowerCase(), (taken.get(nameOf(address).toLowerCase()) ?? 0) + 1);
    const shared = [...step.keys()].filter((address) => taken.get(nameOf(address).toLowerCase())! > 1);
    if (!shared.length) break;
    for (const address of shared) step.set(address, step.get(address)! + 1);
  }
  return new Map(addresses.map((address) => [address, nameOf(address)]));
}

/** The address a new email goes from when none is named: the one the user chose (the `mailboxes.defaultFrom`
 * setting) while it can send, else the first that can. `senders`: the addresses that can send, in order. */
export function defaultMailbox(senders: readonly string[], chosen: string | null | undefined): string | null {
  return senders.find((address) => address.toLowerCase() === chosen) ?? senders[0] ?? null;
}
