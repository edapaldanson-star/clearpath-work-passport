import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { actions, setPersister, type Candidate } from "@/lib/compliance";
import type { Json } from "@/integrations/supabase/types";

interface AuthState { user: User | null; isEmployer: boolean; loading: boolean; syncError: string | null; dossierOwners: Record<string, string | null>; refreshRoles: () => Promise<void>; signOut: () => Promise<void> }
const AuthContext = createContext<AuthState>({ user: null, isEmployer: false, loading: true, syncError: null, dossierOwners: {}, refreshRoles: async () => {}, signOut: async () => {} });
export const useAuth = () => useContext(AuthContext);

/** Owns the session, loads shared dossiers from Cloud, and saves edits back (debounced per dossier). */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isEmployer, setIsEmployer] = useState(false);
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [dossierOwners, setDossierOwners] = useState<Record<string, string | null>>({});
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setUser(data.session?.user ?? null); if (!data.session) setLoading(false); });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED" || event === "INITIAL_SESSION") setUser(session?.user ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const refreshRoles = useCallback(async () => {
    if (!user?.id) { setIsEmployer(false); return; }
    const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
    setIsEmployer(!!data?.some((role) => role.role === "employer"));
  }, [user?.id]);

  useEffect(() => {
    if (!user) { setPersister(null); setIsEmployer(false); setDossierOwners({}); actions.hydrate([], null); return; }
    const uidv = user.id;
    let cancelled = false;
    const pending = timers.current;
    const write = async (c: Candidate, create: boolean) => {
      const { error } = create
        ? await supabase.from("dossiers").insert({ id: c.id, owner_id: uidv, data: c as unknown as NonNullable<Json> })
        : await supabase.from("dossiers").update({ data: c as unknown as NonNullable<Json> }).eq("id", c.id);
      setSyncError(error ? "Some changes couldn't be saved. Check your connection and try again." : null);
    };
    setPersister({
      create: (c) => { void write(c, true); },
      save: (c) => {
        clearTimeout(pending.get(c.id));
        pending.set(c.id, setTimeout(() => { pending.delete(c.id); void write(c, false); }, 500));
      },
    });
    const load = async (first: boolean) => {
      const [roles, rows] = await Promise.all([
        supabase.from("user_roles").select("role").eq("user_id", uidv),
        supabase.from("dossiers").select("id, owner_id, data, created_at").order("created_at", { ascending: false }),
      ]);
      if (cancelled) return;
      setIsEmployer(!!roles.data?.some((r) => r.role === "employer"));
      setDossierOwners(Object.fromEntries((rows.data ?? []).map((row) => [row.id, row.owner_id])));
      if (rows.error) { setSyncError("Couldn't load dossiers. Please refresh."); setLoading(false); return; }
      const list = (rows.data ?? []).map((r) => r.data as unknown as Candidate);
      if (first) {
        const own = rows.data?.find((r) => r.owner_id === uidv);
        actions.hydrate(list, own?.id ?? null);
      } else {
        // Refresh others' records only; never overwrite a dossier with unsaved local edits.
        list.forEach((c) => { if (!pending.has(c.id)) actions.receive(c); });
      }
      setLoading(false);
    };
    setLoading(true);
    void load(true);
    const refresh = () => { if (document.visibilityState === "visible") void load(false); };
    const iv = setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => { cancelled = true; clearInterval(iv); window.removeEventListener("focus", refresh); setPersister(null); };
  }, [user?.id]);

  const signOut = async () => { await supabase.auth.signOut(); };
  return <AuthContext.Provider value={{ user, isEmployer, loading, syncError, dossierOwners, refreshRoles, signOut }}>{children}</AuthContext.Provider>;
}
