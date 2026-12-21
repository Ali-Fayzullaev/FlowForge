"use client";

import { CheckIcon, ChevronsUpDownIcon, GlobeIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type TimezoneOption = { name: string; offset: string };

/** Выбор IANA-зоны с поиском по городу и смещению. Значение уходит в форму скрытым полем. */
export function TimezonePicker({
  id,
  name,
  options,
  defaultValue,
  invalid,
  describedBy,
}: {
  id: string;
  name: string;
  options: TimezoneOption[];
  defaultValue: string;
  invalid?: boolean | undefined;
  describedBy?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(defaultValue);
  const selected = useMemo(() => options.find((o) => o.name === value), [options, value]);

  return (
    <>
      <input type="hidden" name={name} value={value} />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-invalid={invalid}
            aria-describedby={describedBy}
            className="h-9 w-full justify-between px-3 font-normal"
          >
            <span className="flex min-w-0 items-center gap-2">
              <GlobeIcon className="text-muted-foreground" aria-hidden="true" />
              {selected ? (
                <>
                  <span className="truncate">{formatZone(selected.name)}</span>
                  <span className="tabular font-mono text-xs text-muted-foreground">{selected.offset}</span>
                </>
              ) : (
                <span className="text-muted-foreground">Выберите часовой пояс</span>
              )}
            </span>
            <ChevronsUpDownIcon className="text-muted-foreground" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
          <Command>
            <CommandInput placeholder="Город или смещение, например Almaty" />
            <CommandList>
              <CommandEmpty>Ничего не найдено.</CommandEmpty>
              <CommandGroup>
                {options.map((option) => (
                  <CommandItem
                    key={option.name}
                    value={`${option.name} ${option.offset}`}
                    onSelect={() => {
                      setValue(option.name);
                      setOpen(false);
                    }}
                  >
                    <CheckIcon className={cn("size-4", value === option.name ? "opacity-100" : "opacity-0")} />
                    <span className="truncate">{formatZone(option.name)}</span>
                    <span className="tabular ml-auto font-mono text-xs text-muted-foreground">{option.offset}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </>
  );
}

function formatZone(name: string) {
  return name.replaceAll("_", " ").replace("/", " / ");
}
