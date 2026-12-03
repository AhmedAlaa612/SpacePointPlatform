import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/context/AuthContext";
import { getMyAccessSummaryApi, type MyAccessSummary, type ScopedAccessMode } from "@/api/scoped_access";

export function useMyAccessGrants() {
  const { user, activeRole } = useAuth();
  const isPlatformOps = activeRole === "admin" || activeRole === "operations";
  const isPlatformLmsStaff =
    isPlatformOps || activeRole === "facilitator";

  const { data, isLoading } = useQuery<MyAccessSummary>({
    queryKey: ["my-access-grants", user?.id],
    queryFn: getMyAccessSummaryApi,
    enabled: Boolean(user?.id),
    staleTime: 60_000,
  });

  const programModeMap = useMemo(() => {
    const m = new Map<string, ScopedAccessMode>();
    for (const g of data?.program_grants ?? []) {
      if (g.program_id) m.set(g.program_id, g.mode);
    }
    return m;
  }, [data?.program_grants]);

  const cohortModeMap = useMemo(() => {
    return new Map<string, ScopedAccessMode>(
      Object.entries(data?.effective_cohort_modes ?? {}) as [string, ScopedAccessMode][],
    );
  }, [data?.effective_cohort_modes]);

  const programMode = (programId?: string | null): ScopedAccessMode | null => {
    if (isPlatformOps) return "operations";
    if (!programId) return null;
    return programModeMap.get(programId) ?? null;
  };

  const cohortMode = (cohortId?: string | null): ScopedAccessMode | null => {
    if (isPlatformOps) return "operations";
    if (!cohortId) return null;
    return cohortModeMap.get(cohortId) ?? null;
  };

  const hasProgramLms = (programId?: string | null) =>
    isPlatformLmsStaff || programMode(programId) !== null;

  const hasProgramOps = (programId?: string | null) =>
    isPlatformOps || programMode(programId) === "operations";

  const hasCohortLms = (cohortId?: string | null) =>
    isPlatformLmsStaff || cohortMode(cohortId) !== null;

  const hasCohortOps = (cohortId?: string | null) =>
    isPlatformOps || cohortMode(cohortId) === "operations";

  return {
    summary: data ?? null,
    isLoading,
    isPlatformOps,
    isPlatformLmsStaff,
    hasAnyGrant: Boolean(data?.has_any_grant),
    hasOpsGrant: Boolean(data?.has_ops_grant),
    canAuthorCourses: isPlatformLmsStaff || Boolean(user?.roles.includes("lms_author")) || Boolean(data?.can_author_courses),
    programMode,
    cohortMode,
    hasProgramLms,
    hasProgramOps,
    hasCohortLms,
    hasCohortOps,
  };
}
