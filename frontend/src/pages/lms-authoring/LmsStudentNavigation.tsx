import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import {
  getAdminStudentNavigationConfigApi,
  saveStudentNavigationConfigApi,
} from "@/api/lmsNavigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { PageHeader, Spinner } from "@/components/ui/primitives";
import { getErrorMessage } from "@/lib/utils";
import {
  DEFAULT_STUDENT_NAVIGATION_CONFIG,
  STUDENT_NAVIGATION_QUERY_KEY,
  type StudentNavigationItem,
} from "@/lib/studentNavigation";
import { NAV_ITEMS } from "@/pages/learn/nav/navItems";

function Toggle({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? "bg-primary" : "bg-muted"
      }`}
    >
      <span
        className={`inline-block size-5 rounded-full bg-background shadow-sm transition-transform ${
          checked ? "translate-x-[22px]" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

export default function LmsStudentNavigation() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const configQuery = useQuery({
    queryKey: STUDENT_NAVIGATION_QUERY_KEY,
    queryFn: getAdminStudentNavigationConfigApi,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const config = configQuery.data ?? DEFAULT_STUDENT_NAVIGATION_CONFIG;

  const saveMutation = useMutation({
    mutationFn: saveStudentNavigationConfigApi,
    onSuccess: (saved) => {
      queryClient.setQueryData(STUDENT_NAVIGATION_QUERY_KEY, saved);
    },
    onError: (error: unknown) =>
      toast.error(getErrorMessage(error, "Could not save student navigation settings.")),
  });

  const updateVisibility = (item: StudentNavigationItem, visible: boolean) => {
    if ((item === "home" && !visible) || saveMutation.isPending) return;
    const items = new Set(config.visible_items);
    if (visible) items.add(item);
    else items.delete(item);
    saveMutation.mutate({
      ...config,
      visible_items: NAV_ITEMS.filter((navItem) => items.has(navItem.key)).map((navItem) => navItem.key),
    });
  };

  const resetToDefaults = () => {
    if (saveMutation.isPending) return;
    saveMutation.mutate({
      visible_items: [...DEFAULT_STUDENT_NAVIGATION_CONFIG.visible_items],
      show_active_program_shortcut: DEFAULT_STUDENT_NAVIGATION_CONFIG.show_active_program_shortcut,
    });
  };

  if (configQuery.isLoading) return <Spinner />;

  if (configQuery.isError) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Student Navigation" />
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p>{getErrorMessage(configQuery.error, "Could not load student navigation settings.")}</p>
          <Button type="button" variant="outline" className="mt-3" onClick={() => void configQuery.refetch()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Student Navigation"
        subtitle="Choose which destinations and shortcuts appear in the student LMS."
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={resetToDefaults}
              disabled={saveMutation.isPending}
            >
              <RotateCcw className="mr-2 size-4" />
              {saveMutation.isPending ? "Saving..." : "Reset defaults"}
            </Button>
          </div>
        }
      />

      <p className="text-sm text-muted-foreground">
        These settings apply to all students on desktop and mobile. Students see saved changes after refreshing or
        returning to the LMS. Changes save automatically. Hiding a destination does not change access to its page.
      </p>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {saveMutation.isPending ? "Saving changes..." : "Settings are saved automatically when a toggle changes."}
      </p>

      <section className="rounded-2xl border border-border bg-card">
        <div className="border-b border-border p-4">
          <h2 className="font-semibold">Student destinations</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Home is always available. On mobile, enabled destinations are in a horizontally scrollable tab bar.
          </p>
        </div>
        <div className="divide-y divide-border">
          {NAV_ITEMS.map((item) => {
            const checked = config.visible_items.includes(item.key);
            const required = item.key === "home";
            return (
              <div
                key={item.key}
                className="flex items-center justify-between gap-4 px-4 py-3.5"
              >
                <span>
                  <span className="block text-sm font-medium">{item.label}</span>
                  <span className="block text-xs text-muted-foreground">
                    {item.to ?? "Opens the internship application form"}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {required && <span className="text-xs text-muted-foreground">Always on</span>}
                  <Toggle
                    checked={checked}
                    disabled={required || saveMutation.isPending}
                    label={`${item.label} ${required ? "always visible" : "visible in student navigation"}`}
                    onChange={(visible) => updateVisibility(item.key, visible)}
                  />
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center justify-between gap-4">
          <span>
            <span className="block text-sm font-semibold">Active program shortcut</span>
            <span className="mt-1 block text-sm text-muted-foreground">
              Show the student&apos;s current program shortcut at the bottom of the desktop sidebar and mobile bar.
            </span>
          </span>
          <Toggle
            checked={config.show_active_program_shortcut}
            disabled={saveMutation.isPending}
            onChange={(visible) => {
              if (!saveMutation.isPending) {
                saveMutation.mutate({ ...config, show_active_program_shortcut: visible });
              }
            }}
            label="Show active program shortcut"
          />
        </div>
      </section>
    </div>
  );
}
