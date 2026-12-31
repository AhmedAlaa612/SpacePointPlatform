import { useQuery } from "@tanstack/react-query"
import { listCoursesApi } from "@/api/lms_admin"
import { listMissionsAdminApi } from "@/api/missions_admin"
import type { PrerequisiteItemType } from "@/api/lms_prerequisites"
import { SearchableSelect } from "@/components/ui/SearchableSelect"

/** Course-or-mission dropdown, shared by the prerequisites picker
 * (originally `LmsPrerequisites.tsx`, extracted 2026-08-12 so course/mission
 * detail pages can mount an inline "add prerequisite" picker too). */
export function ItemPicker({
  type, value, onChange, exclude,
}: { type: PrerequisiteItemType; value: string; onChange: (id: string) => void; exclude?: string }) {
  const { data: courses = [] } = useQuery({ queryKey: ["lms-admin-courses"], queryFn: listCoursesApi, enabled: type === "course" })
  const { data: missions = [] } = useQuery({ queryKey: ["missions-admin-list"], queryFn: listMissionsAdminApi, enabled: type === "mission" })
  const options = type === "course" ? courses : missions
  const label = type === "course" ? "a course" : "a mission"
  return (
    <SearchableSelect
      value={value}
      onChange={onChange}
      placeholder={`Select ${label}...`}
      searchPlaceholder={`Search ${type}...`}
      options={[
        { value: "", label: `Select ${label}...` },
        ...options.filter((o) => o.id !== exclude).map((o) => ({ value: o.id, label: o.title })),
      ]}
    />
  )
}
