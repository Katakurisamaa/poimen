import { contextToUserInfo, type UserContextRecord } from "@/lib/auth-contexts";

export function readJsonStorage<T = any>(key: string): T | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    window.localStorage.removeItem(key);
    return null;
  }
}

export function getActiveContext() {
  return readJsonStorage<UserContextRecord>("poimen_active_context");
}

export function getActiveUserInfo() {
  const context = getActiveContext();
  if (context) return contextToUserInfo(context);
  return readJsonStorage("poimen_user_info");
}

export function getActiveSpaceType() {
  const context = getActiveContext();
  if (!context) return "hub";
  if (context.context_type === "integration") return "integration";
  if (context.context_type === "cellules") return "cellules";
  if (context.context_type === "family") return "family";
  if (context.context_type === "super_admin") return "admin";
  return "hub";
}

export function clearActiveSpace() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem("poimen_active_context");
  window.localStorage.removeItem("poimen_user_info");
  window.localStorage.removeItem("selected_family");
  window.localStorage.removeItem("is_super_admin");
}

export function broadcastSessionChange() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("poimen-session-change"));
  window.dispatchEvent(new Event("storage"));
}

export async function applyUserContext(context: UserContextRecord, supabaseClient?: any): Promise<string> {
  if (typeof window === "undefined") return "/dashboard";
  const userInfo = contextToUserInfo(context);

  window.localStorage.setItem("poimen_active_context", JSON.stringify(context));
  window.localStorage.setItem("poimen_user_info", JSON.stringify(userInfo));
  window.localStorage.removeItem("poimen_space_exited");

  if (context.context_type === "super_admin") {
    window.localStorage.setItem("is_super_admin", "true");
    window.localStorage.removeItem("selected_family");
    broadcastSessionChange();
    return "/dashboard/admin";
  }

  window.localStorage.removeItem("is_super_admin");

  if (context.church_id && supabaseClient) {
    try {
      const { data: chInfo } = await supabaseClient
        .from("churches")
        .select("*")
        .eq("id", context.church_id)
        .maybeSingle();
      if (chInfo) {
        window.localStorage.setItem("selected_church", JSON.stringify(chInfo));
      }
    } catch (e) {
      console.warn("Could not load church info:", e);
    }
  }

  if (context.bergerie_id && supabaseClient) {
    try {
      const { data: familyInfo } = await supabaseClient
        .from("bergeries")
        .select("*")
        .eq("id", context.bergerie_id)
        .maybeSingle();
      if (familyInfo) {
        window.localStorage.setItem("selected_family", JSON.stringify(familyInfo));
      }
    } catch (e) {
      console.warn("Could not load family info:", e);
    }
  } else {
    window.localStorage.removeItem("selected_family");
  }

  broadcastSessionChange();
  return context.context_type === "cellules" ? "/dashboard/cellules" : "/dashboard";
}
