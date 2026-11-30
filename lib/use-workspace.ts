"use client";
import { useEffect, useState } from "react";
import { getActiveContext, getActiveUserInfo, readJsonStorage } from "@/lib/client-session";

export function useWorkspace() {
  const [workspace, setWorkspace] = useState({ ready: false, role: "", name: "", churchName: "Poimén", familyName: "", hasFamily: false, isCellules: false, isSuperAdmin: false, isConseiller: false, active: false });
  useEffect(() => {
    const refresh = () => {
      const pathname = typeof window !== "undefined" ? window.location.pathname : "";
      const inAdmin = pathname.startsWith("/dashboard/admin");
      const inCellules = pathname.startsWith("/dashboard/cellules");
      const context = getActiveContext();
      const user = getActiveUserInfo();
      const family = readJsonStorage<{ name?: string }>("selected_family");
      const church = readJsonStorage<{ name?: string }>("selected_church");
      const role = user?.role || "";
      const exited = !inAdmin && localStorage.getItem("poimen_space_exited") === "true";
      const isCellules = inCellules || (!exited && context?.context_type === "cellules");
      const hasFamily = !inAdmin && !exited && context?.context_type !== "integration" && context?.context_type !== "cellules" && (!!family || context?.context_type === "family");
      const isSuperAdmin = inAdmin || (!exited && (role === "super_admin" || context?.context_type === "super_admin" || localStorage.getItem("is_super_admin") === "true"));
      const active = inAdmin || isCellules || (!exited && (hasFamily || isSuperAdmin || role === "admin" || role === "super_admin" || role.startsWith("integration_")));
      setWorkspace({
        ready: true,
        role: inAdmin ? "super_admin" : role,
        name: [user?.firstName, user?.lastName].filter(Boolean).join(" "),
        churchName: church?.name || (isSuperAdmin ? "Administration centrale" : "Poimén"),
        familyName: family?.name || "Famille de disciples",
        hasFamily,
        isCellules,
        isSuperAdmin,
        isConseiller: inAdmin ? false : !!user?.isConseiller,
        active,
      });
    };
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("poimen-session-change", refresh);
    return () => { window.removeEventListener("storage", refresh); window.removeEventListener("poimen-session-change", refresh); };
  }, []);
  return workspace;
}
