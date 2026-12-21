"use client";

import PoimenLogo from "@/components/brand/PoimenLogo";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, MapPin, ShieldCheck, Users, UserRoundCheck } from "lucide-react";
import { supabase, getSafeUser, clearLocalSession } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { adminSignUp, authenticateFamilyLeader } from "@/app/actions/auth";
import { contextLabel, contextToUserInfo, inferContextType, type UserContextRecord } from "@/lib/auth-contexts";
import Link from "next/link";
import styles from "../Access.module.css";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [church, setChurch] = useState<{ name: string; city: string } | null>(null);
  const [availableContexts, setAvailableContexts] = useState<UserContextRecord[]>([]);

  // Safely initialize state after mount to avoid server/client mismatch and effect warnings
  useEffect(() => {
    const checkActiveSession = async () => {
      try {
        const user = await getSafeUser();
        if (user) {
          setLoading(true);
          const cleanEmail = user.email?.toLowerCase().trim() || "";
          const { data: profile } = await supabase
            .from("profiles")
            .select("*")
            .eq("id", user.id)
            .maybeSingle();

          const contexts = await loadContexts(user.id, cleanEmail, profile);
          await continueWithContexts(contexts);
        }
      } catch (e) {
        console.error("Error checking active session:", e);
        await clearLocalSession().catch(() => {});
        setLoading(false);
      }
    };

    checkActiveSession();

    const savedChurch = localStorage.getItem("selected_church");
    if (savedChurch) {
      try {
        const parsed = JSON.parse(savedChurch);
        setTimeout(() => setChurch(parsed), 0);
      } catch (e) {}
    }

    const savedEmail = localStorage.getItem("poimen_remember_email");
    if (savedEmail) {
      setTimeout(() => {
        setEmail(savedEmail);
        setRememberMe(true);
      }, 0);
    }
  }, []);

  const legacyProfileToContext = (profile: any, userId: string, cleanEmail: string): UserContextRecord => ({
    id: `legacy-${userId}`,
    user_id: userId,
    email: profile?.email || cleanEmail,
    context_type: inferContextType(profile?.role, profile?.bergerie_id),
    role: profile?.role || "membre",
    church_id: profile?.church_id || null,
    bergerie_id: profile?.bergerie_id || null,
    display_name: profile?.display_name || cleanEmail.split("@")[0],
    active: true
  });

  const loadContexts = async (userId: string, cleanEmail: string, fallbackProfile?: any) => {
    const { data: contexts, error: contextsError } = await supabase
      .from("user_contexts")
      .select("*")
      .eq("user_id", userId)
      .order("context_type", { ascending: true });

    if (contextsError) throw new Error("Impossible de vérifier vos accès. Réessayez plus tard.");
    if (contexts?.length) {
      return contexts.filter(context => context.active === true) as UserContextRecord[];
    }

    if (fallbackProfile?.active === true) {
      return [legacyProfileToContext(fallbackProfile, userId, cleanEmail)];
    }

    return [];
  };

  const applyContext = async (context: UserContextRecord) => {
    const userInfo = contextToUserInfo(context);

    localStorage.setItem("poimen_active_context", JSON.stringify(context));
    localStorage.setItem("poimen_user_info", JSON.stringify(userInfo));
    localStorage.removeItem("poimen_space_exited");

    if (context.context_type === "super_admin") {
      localStorage.setItem("is_super_admin", "true");
      localStorage.removeItem("selected_family");
      router.push("/dashboard/admin");
      return;
    }

    localStorage.removeItem("is_super_admin");

    if (context.church_id) {
      const { data: chInfo } = await supabase
        .from("churches")
        .select("*")
        .eq("id", context.church_id)
        .maybeSingle();
      if (chInfo) {
        localStorage.setItem("selected_church", JSON.stringify(chInfo));
      }
    }

    if (context.bergerie_id) {
      const { data: familyInfo } = await supabase
        .from("bergeries")
        .select("*")
        .eq("id", context.bergerie_id)
        .maybeSingle();
      if (familyInfo) {
        localStorage.setItem("selected_family", JSON.stringify(familyInfo));
      }
    } else {
      localStorage.removeItem("selected_family");
    }

    router.push(context.context_type === "cellules" ? "/dashboard/cellules" : "/dashboard");
  };

  const continueWithContexts = async (contexts: UserContextRecord[]) => {
    if (contexts.length > 1) {
      localStorage.removeItem("poimen_active_context");
      localStorage.removeItem("poimen_user_info");
      localStorage.removeItem("selected_family");
      localStorage.removeItem("is_super_admin");
      localStorage.removeItem("poimen_space_exited");
      setAvailableContexts(contexts);
      setLoading(false);
      return;
    }

    if (contexts.length === 1) {
      await applyContext(contexts[0]);
      return;
    }

    router.push("/dashboard");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const cleanEmail = email.toLowerCase().trim();

    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (authError) throw authError;

      if (rememberMe) {
        localStorage.setItem("poimen_remember_email", cleanEmail);
      } else {
        localStorage.removeItem("poimen_remember_email");
      }

      const mapToDBRole = (role: string) => {
        if (!role) return "membre";
        const r = role.toLowerCase().trim();
        if (r === 'responsable') return 'responsable de brebi';
        if (r === 'second') return 'second du berger';
        return r;
      };

      // Récupérer le profil pour stocker les infos de session locales
      const { data: profile, error: profErr } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", data.user?.id)
        .single();

      if (profErr) {
        console.error("Login Page submit: Error fetching profile from DB:", profErr.message, profErr.details);
      }

      let activeProfile = profile;
      if (!activeProfile && data.user) {
        // Self-healing profile on login
        // Check integration responsable
        const { data: churchData } = await supabase
          .from("churches")
          .select("*")
          .eq("integration_email", cleanEmail)
          .maybeSingle();

        if (churchData) {
          const displayName = (churchData.integration_first_name && churchData.integration_last_name)
            ? `${churchData.integration_first_name} ${churchData.integration_last_name}`
            : "Responsable Intégration";

          const { data: newProfile, error: insErr } = await supabase
            .from("profiles")
            .insert({
              id: data.user.id,
              email: cleanEmail,
              display_name: displayName,
              role: "integration_responsable",
              church_id: churchData.id
            })
            .select()
            .single();
          if (insErr) console.error("Self-healing: Error inserting responsable integration profile:", insErr);
          if (newProfile) activeProfile = newProfile;
        } else {
          // Check pending counselor
          const { data: pendingCounselor } = await supabase
            .from("pending_counselors")
            .select("*")
            .eq("email", cleanEmail)
            .maybeSingle();

          if (pendingCounselor) {
            const displayName = `${pendingCounselor.first_name} ${pendingCounselor.last_name}`;
            const { data: newProfile, error: insErr } = await supabase
              .from("profiles")
              .insert({
                id: data.user.id,
                email: cleanEmail,
                display_name: displayName,
                role: mapToDBRole(pendingCounselor.role),
                church_id: pendingCounselor.church_id
              })
              .select()
              .single();
            if (insErr) console.error("Self-healing: Error inserting pending counselor profile:", insErr);
            if (newProfile) {
              activeProfile = newProfile;
              await supabase.from("pending_counselors").delete().eq("id", pendingCounselor.id);
            }
          } else {
            // Check member
            const { data: member } = await supabase
              .from("members")
              .select("*, bergeries(*)")
              .eq("email", cleanEmail)
              .maybeSingle();

            if (member) {
              const displayName = `${member.first_name} ${member.last_name}`;
              const dbRole = mapToDBRole(member.status);
              const { data: newProfile, error: insErr } = await supabase
                .from("profiles")
                .insert({
                  id: data.user.id,
                  email: cleanEmail,
                  display_name: displayName,
                  role: dbRole,
                  bergerie_id: member.bergerie_id,
                  church_id: member.bergeries?.church_id
                })
                .select()
                .single();
              if (insErr) console.error(`Self-healing: Error inserting member profile (role: ${dbRole}):`, insErr);
              if (newProfile) activeProfile = newProfile;
            }
          }
        }

        // ULTIMATE FALLBACK: If still no profile, create a default profile row for this auth user!
        if (!activeProfile) {
          const { data: chData } = await supabase.from("churches").select("id").limit(1);
          const defaultChurchId = chData?.[0]?.id;
          const displayName = cleanEmail.split('@')[0] || "Nouvel Équipier";
          
          const { data: newProfile, error: insErr } = await supabase
            .from("profiles")
            .insert({
              id: data.user.id,
              email: cleanEmail,
              display_name: displayName,
              role: "integration_counselor",
              church_id: defaultChurchId
            })
            .select()
            .single();
            
          if (!insErr && newProfile) {
            activeProfile = newProfile;
          } else {
            console.error("Ultimate fallback profile creation failed:", insErr);
          }
        }
      }

      const contexts = await loadContexts(data.user.id, cleanEmail, activeProfile);
      await continueWithContexts(contexts);
    } catch (err: any) {
      // Intercept credentials error to see if they are a first-time integration user
      if (err.message === "Invalid login credentials") {
        try {
          // Check if this user is a family leader connecting with their family code
          const famRes = await authenticateFamilyLeader({ email: cleanEmail, accessCode: password });
          if (famRes.success && famRes.user) {
            const { error: famSignInErr } = await supabase.auth.signInWithPassword({
              email: cleanEmail,
              password,
            });
            if (famSignInErr) throw famSignInErr;

            const contexts = famRes.context
              ? [famRes.context as UserContextRecord]
              : await loadContexts(famRes.user.id, cleanEmail);
            await continueWithContexts(contexts);
            return;
          }

          const res = await adminSignUp(cleanEmail, password);
          if (!res.success) {
            throw new Error(res.error);
          }

          if (res.requiresPrimaryPassword) {
            setError("Cette adresse existe deja. La casquette a ete ajoutee si le code est valide : reconnectez-vous avec votre mot de passe principal pour choisir l'espace.");
            setLoading(false);
            return;
          }

          const signUpUser = res.user;
          if (signUpUser) {
            // Sign in client-side to establish token session
            const { error: signInErr } = await supabase.auth.signInWithPassword({
              email: cleanEmail,
              password,
            });
            if (signInErr) throw signInErr;

            const contexts = res.context
              ? [res.context as UserContextRecord]
              : await loadContexts(signUpUser.id, cleanEmail);
            await continueWithContexts(contexts);
            return;
          }
        } catch (innerErr: any) {
          console.error("Dynamic signup error:", innerErr);
          setError(innerErr.message || "Email ou mot de passe incorrect");
          setLoading(false);
          return;
        }
      }

      setError(err.message === "Invalid login credentials" ? "Email ou mot de passe incorrect" : err.message);
      setLoading(false);
    }
  };

  return (
    <main className={styles.authPage}>
      <div className={styles.authShell} data-poimen-reveal="">
        <div className={styles.authBrand}><PoimenLogo size="lg" /></div>
        <section className={styles.authPanel} aria-labelledby="login-title">
          <h1 id="login-title" className={styles.authHeading}>Connexion</h1>
          <p className={styles.hint}>Accédez à votre espace Poimén.</p>
          
          {error && (
            <p className={styles.authError} role="alert">{error}</p>
          )}
          
          {church && (
            <div className={styles.authContext}>
              <MapPin size={16} aria-hidden="true" />
              <span>{church.name}</span>
              <Link href="/">Changer d’église</Link>
            </div>
          )}

          {availableContexts.length > 1 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 22 }}>
              <p style={{ margin: 0, color: "var(--text)", fontSize: 13, fontWeight: 700 }}>Choisissez votre espace</p>
              {availableContexts.map((context) => {
                const Icon = context.context_type === "super_admin" ? ShieldCheck : context.context_type === "integration" ? UserRoundCheck : Users;

                return (
                  <button
                    key={context.id || `${context.context_type}-${context.role}-${context.bergerie_id || context.church_id}`}
                    type="button"
                    onClick={() => applyContext(context)}
                    className="glass"
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      padding: "13px 14px",
                      border: "1px solid var(--line)",
                      color: "var(--text)",
                      cursor: "pointer",
                      textAlign: "left"
                    }}
                  >
                    <span style={{ width: 38, height: 38, borderRadius: "50%", display: "grid", placeItems: "center", background: "var(--gold-glow)", color: "var(--gold)", flex: "0 0 auto" }}>
                      <Icon size={18} />
                    </span>
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: "block", fontWeight: 800, fontSize: 14 }}>{contextLabel(context)}</span>
                      <span style={{ display: "block", color: "var(--muted)", fontSize: 11, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {context.display_name || context.email} · {context.role}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <form onSubmit={submit} className={styles.form} aria-busy={loading}>
            <div>
              <label htmlFor="login-email">Adresse e-mail</label>
              <input id="login-email" autoComplete="username" type="email" value={email} onChange={e => setEmail(e.target.value)} required />
            </div>
            <div>
              <label htmlFor="login-password">Mot de passe</label>
              <div className={styles.password}>
                <input id="login-password" autoComplete="current-password" type={show ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} required />
                <button type="button" className={styles.close} aria-label={show ? "Masquer le mot de passe" : "Afficher le mot de passe"} aria-pressed={show} onClick={() => setShow(!show)}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
              </div>
            </div>
            <label className={styles.remember}>
              <input type="checkbox" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)} />
              Se souvenir de moi
            </label>
            <button type="submit" className={styles.submit} disabled={loading}>
              {loading ? "Connexion en cours…" : "Se connecter"}
              {loading ? <Loader2 className={styles.spinner} size={18} aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />}
            </button>
            <p className={styles.formHelp}>Mot de passe oublié ? Contactez le support de votre église.</p>
          </form>
        </section>
        <div className={styles.authLinks}>
          <Link className={styles.authBack} href="/"><ArrowLeft size={16} aria-hidden="true" /> Accueil</Link>
          <Link className={styles.authBack} href="/cellules/connexion">Connexion Cellules de maison</Link>
        </div>
      </div>
    </main>
  );
}
