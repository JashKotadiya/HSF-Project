"use client";

import type { ReactNode } from "react";
import Link from "next/link";

export type Filters = {
  search: string;
  status: string;
  causes: string[];
  skills: string[];
};

function toggle(list: string[], value: string) {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export default function ProjectFilters({
  filters,
  onChange,
  onClear,
  causeOptions,
  skillOptions,
  canUseMyInterests,
  useMyInterests,
  onToggleUseMyInterests,
  savedInterests,
  interestsLoading,
  interestsError,
  onRetryInterests,
}: {
  filters: Filters;
  onChange: (filters: Filters) => void;
  onClear: () => void;
  causeOptions: string[];
  skillOptions: string[];
  canUseMyInterests: boolean;
  useMyInterests: boolean;
  onToggleUseMyInterests: () => void;
  savedInterests: string[];
  interestsLoading: boolean;
  interestsError: boolean;
  onRetryInterests: () => void;
}) {
  const hasFilters = useMyInterests || filters.search || filters.status !== "Active" || filters.causes.length > 0 || filters.skills.length > 0;

  return (
    <div className="hsf-panel hsf-filter-panel space-y-6 p-5">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <label htmlFor="search" className="block text-sm font-semibold text-[#1A1A1A]">
            Search Projects
          </label>
          {hasFilters && (
            <button
              type="button"
              onClick={onClear}
              className="hsf-link text-xs"
            >
              Clear all
            </button>
          )}
        </div>
        <input
          type="search"
          id="search"
          value={filters.search}
          onChange={(e) => onChange({ ...filters, search: e.target.value })}
          placeholder="Title, organization, skill..."
          className="hsf-input"
        />
      </div>

      <div>
        <label htmlFor="status" className="mb-2 block text-sm font-semibold text-[#1A1A1A]">
          Status
        </label>
        <select
          id="status"
          value={filters.status}
          onChange={(e) => onChange({ ...filters, status: e.target.value })}
          className="hsf-input"
        >
          <option value="Active">Active</option>
          <option value="">All statuses</option>
          <option value="Draft">Draft</option>
          <option value="Closed">Closed</option>
        </select>
      </div>

      {(causeOptions.length > 0 || canUseMyInterests) && (
        <CheckboxGroup
          title="Interests / Cause Areas"
          options={causeOptions}
          selected={filters.causes}
          onToggle={(cause) => onChange({ ...filters, causes: toggle(filters.causes, cause) })}
          footer={canUseMyInterests ? (
            <div className="pt-2">
              <label className="flex cursor-pointer items-start gap-2 pl-1">
                <input
                  type="checkbox"
                  checked={useMyInterests}
                  disabled={!useMyInterests && (interestsLoading || interestsError || savedInterests.length === 0)}
                  onChange={onToggleUseMyInterests}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#D9E2EC] text-[#114160] focus:ring-[#2182BF] disabled:cursor-not-allowed disabled:opacity-60"
                />
                <span className="text-xs text-[#5B6B7C]">
                  Use my interests
                </span>
              </label>
              {interestsLoading ? <p role="status" className="mt-2 text-xs text-[#5B6B7C]">Loading your interests...</p> : interestsError ? (
                <p role="alert" className="mt-2 text-xs text-[#9B1C1C]">
                  Couldn&apos;t load your saved interests.
                  <button type="button" className="ml-1 hsf-link" onClick={onRetryInterests}>Retry interests</button>
                </p>
              ) : savedInterests.length === 0 ? (
                <p className="mt-2 text-xs text-[#5B6B7C]"><Link href="/volunteer/profile#interests-heading" className="hsf-link">Add interests in your profile</Link>, then return to use them here.</p>
              ) : null}
            </div>
          ) : null}
        />
      )}

      {skillOptions.length > 0 && (
        <CheckboxGroup
          title="Skills Needed"
          options={skillOptions}
          selected={filters.skills}
          onToggle={(skill) => onChange({ ...filters, skills: toggle(filters.skills, skill) })}
        />
      )}
    </div>
  );
}

function CheckboxGroup({
  title,
  options,
  selected,
  onToggle,
  footer,
}: {
  title: string;
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  footer?: ReactNode;
}) {
  return (
    <div>
      <h3 className="mb-3 text-sm font-semibold text-[#1A1A1A]">{title}</h3>
      <div className="max-h-56 space-y-2 overflow-y-auto py-1 pl-1 pr-2">
        {options.map((option) => (
          <label key={option} className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={selected.includes(option)}
              onChange={() => onToggle(option)}
              className="h-4 w-4 shrink-0 rounded border-[#D9E2EC] text-[#114160] focus:ring-[#2182BF]"
            />
            <span className="text-sm text-[#5B6B7C] hover:text-[#1A1A1A]">{option}</span>
          </label>
        ))}
      </div>
      {footer}
    </div>
  );
}
