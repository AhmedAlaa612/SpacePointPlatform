import { useAuth } from "@/context/AuthContext";
import { PageHeader } from "@/components/ui/primitives";
import { OrbitPortalPanel } from "@/pages/lms-authoring/components/OrbitPortalPanel";

export default function LmsOrbitAdmin() {
  const { currentUser, activeRole } = useAuth();
  const effectiveRole = activeRole ?? currentUser?.role ?? "";
  const isOrgRole = effectiveRole === "organization";
  const isStaff = !isOrgRole && ["admin", "operations", "facilitator", "lms_author"].includes(effectiveRole);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Orbit" />
      <OrbitPortalPanel scope={isStaff ? "admin" : "instructor"} isOrgRole={isOrgRole} />
    </div>
  );
}
