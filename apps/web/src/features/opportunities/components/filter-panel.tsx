import { WORK_MODES, type LocationView, type WorkMode } from "@radar/contracts";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { DiscoveryFilters } from "../discovery-filters";
import { WORK_MODE_LABELS } from "../work-mode-labels";

type Option = { label: string; value: string };

const TRIGGER_CLASS =
  "rounded-[6px] border-[#dedad2] bg-white font-[family-name:Lora,Georgia,serif] font-medium text-[#111827] hover:bg-[#F5F2EC] data-popup-open:bg-[#F5F2EC]";
const CONTENT_CLASS = "rounded-[6px] font-[family-name:Lora,Georgia,serif] ring-[#dedad2]";
const ITEM_CLASS = "focus:bg-[#F5F2EC] focus:text-[#111827]";

export function FilterPanel({
  locations,
  filters,
  hasFilters,
  onChange,
  onClear,
}: {
  locations: LocationView[];
  filters: DiscoveryFilters;
  hasFilters: boolean;
  onChange: (changes: Partial<DiscoveryFilters>) => void;
  onClear: () => void;
}) {
  const { states } = locationOptions(locations);
  const workModes = WORK_MODES.map((mode) => ({ label: WORK_MODE_LABELS[mode], value: mode }));

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Select
        items={[{ label: "Any location", value: null }, ...states]}
        value={filters.location ?? null}
        onValueChange={(location) => onChange({ location: location ?? undefined })}
      >
        <SelectTrigger aria-label="Location" className={`${TRIGGER_CLASS} min-w-40`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className={CONTENT_CLASS}>
          <SelectItem value={null} className={ITEM_CLASS}>Any location</SelectItem>
          <OptionGroup label="States" options={states} />
        </SelectContent>
      </Select>

      <Select
        items={[{ label: "Any work mode", value: null }, ...workModes]}
        value={filters.workMode ?? null}
        onValueChange={(workMode: WorkMode | null) => onChange({ workMode: workMode ?? undefined })}
      >
        <SelectTrigger aria-label="Work mode" className={`${TRIGGER_CLASS} min-w-36`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className={CONTENT_CLASS}>
          <SelectItem value={null} className={ITEM_CLASS}>Any work mode</SelectItem>
          {workModes.map(({ label, value }) => (
            <SelectItem key={value} value={value} className={ITEM_CLASS}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {hasFilters && (
        <Button variant="ghost" onClick={onClear}>
          <X aria-hidden />
          Clear filters
        </Button>
      )}
    </div>
  );
}

function OptionGroup({ label, options }: { label: string; options: Option[] }) {
  if (!options.length) return null;
  return (
    <SelectGroup>
      <SelectLabel>{label}</SelectLabel>
      {options.map(({ label, value }) => (
        <SelectItem key={value} value={value} className={ITEM_CLASS}>
          {label}
        </SelectItem>
      ))}
    </SelectGroup>
  );
}

function locationOptions(locations: LocationView[]) {
  const states = new Map<string, Option>();
  for (const { stateRegion } of locations) {
    if (stateRegion && !states.has(stateRegion))
      states.set(stateRegion, { label: stateRegion, value: stateRegion });
  }
  const byLabel = (a: Option, b: Option) => a.label.localeCompare(b.label);
  return { states: [...states.values()].sort(byLabel) };
}
