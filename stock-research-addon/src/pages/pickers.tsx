import type { Account } from "@wealthfolio/addon-sdk";
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@wealthfolio/ui";
import { type Choice, INDEXES, MOST_COMPARED, toggled } from "../lib/scope";

/** Any mix of investment accounts; none chosen means all of them. */
export function AccountPicker({ accounts, chosen, onChange }: { accounts: Account[]; chosen: string[]; onChange: (ids: string[]) => void }) {
  const kept = accounts.filter((a) => chosen.includes(a.id));
  const label = !kept.length ? "All investment accounts" : kept.length <= 2 ? kept.map((a) => a.name).join(", ") : `${kept.length} accounts`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="sr-menu" aria-label={`Accounts: ${label}`} />}>
        <span>{label}</span> <span aria-hidden="true">▾</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="sr-menu-list">
        <DropdownMenuCheckboxItem checked={!kept.length} onCheckedChange={() => onChange([])}>
          All investment accounts
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {accounts.map((a) => (
          <DropdownMenuCheckboxItem
            key={a.id}
            closeOnClick={false}
            checked={kept.includes(a)}
            onCheckedChange={() => onChange(toggled(kept.map((k) => k.id), a.id))}
          >
            {a.name}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ComparePicker({ compared, holdings, onChange }: { compared: Choice[]; holdings: Choice[]; onChange: (ids: string[]) => void }) {
  const ids = compared.map((c) => c.id);
  const group = (title: string, choices: Choice[]) => (
    <DropdownMenuGroup>
      <DropdownMenuLabel>{title}</DropdownMenuLabel>
      {choices.map((c) => (
        <DropdownMenuCheckboxItem
          key={c.id}
          closeOnClick={false}
          checked={ids.includes(c.id)}
          disabled={ids.length >= MOST_COMPARED && !ids.includes(c.id)}
          onCheckedChange={() => onChange(toggled(ids, c.id))}
        >
          {c.name}
        </DropdownMenuCheckboxItem>
      ))}
    </DropdownMenuGroup>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="sr-menu" />}>
        <span>Compare with{ids.length ? ` (${ids.length})` : ""}</span> <span aria-hidden="true">▾</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="sr-menu-list">
        {group(`Indexes · up to ${MOST_COMPARED} in all`, INDEXES)}
        <DropdownMenuSeparator />
        {group("Your holdings", holdings)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
