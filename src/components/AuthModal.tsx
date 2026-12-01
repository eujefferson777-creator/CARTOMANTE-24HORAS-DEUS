import React, { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  UserPlus,
  X,
} from 'lucide-react';
import { ADMIN_EMAIL, auth, db, googleProvider } from '../firebase';

export type AuthMode = 'login' | 'register' | 'reset';
export type AuthRole = 'consulente' | 'cartomante' | 'admin';

interface AuthModalProps {
  initialMode?: AuthMode;
  initialRole?: AuthRole;
  openProfileAfterLogin?: boolean;
  onClose: () => void;
  onAuthValidationStart?: () => void;
  onAuthValidationEnd?: () => void;
  onGoToWorkWithUs?: () => void;
  onAuthenticated: (
    user: User,
    preferredDisplayName?: string,
    authenticatedRole?: AuthRole
  ) => Promise<void> | void;
}

const ROLE_CONFIG: Record<
  AuthRole,
  {
    label: string;
    eyebrow: string;
    titleLogin: string;
    description: string;
  }
> = {
  consulente: {
    label: 'Consulente',
    eyebrow: 'Área do Consulente',
    titleLogin: 'Entrar como Consulente',
    description:
      'Acesse sua conta para consultar cartomantes e gerenciar seu próprio perfil com foto, signo, biografia e publicações.',
  },
  cartomante: {
    label: 'Cartomante',
    eyebrow: 'Portal da Cartomante',
    titleLogin: 'Entrar como Cartomante',
    description:
      'Acesso exclusivo para cartomantes já vinculadas pelo Administrador no diretório do santuário.',
  },
  admin: {
    label: 'Admin',
    eyebrow: 'Administração do Santuário',
    titleLogin: 'Entrar como Administrador',
    description:
      'Acesso restrito aos administradores autorizados para gerenciar cartomantes, usuários online, valores e moderação.',
  },
};

function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const message = err instanceof Error ? err.message : String(err || '');

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'E-mail ou senha incorretos. Confira seus dados ou crie uma nova conta de consulente.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Este e-mail já possui cadastro. Acesse pela aba "Entrar" ou recupere sua senha.';
  }
  if (code === 'auth/weak-password') {
    return 'A senha deve ter pelo menos 6 caracteres.';
  }
  if (code === 'auth/invalid-email') {
    return 'Informe um endereço de e-mail válido.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Login por E-mail e Senha ainda precisa ser ativado no Firebase Console (Authentication → Sign-in method → E-mail/senha). Você também pode entrar via Google/Gmail abaixo.';
  }
  if (code === 'auth/popup-closed-by-user' || message.includes('popup-closed-by-user')) {
    return 'A janela de autenticação do Google foi fechada antes da conclusão.';
  }
  if (code === 'auth/popup-blocked') {
    return 'O navegador bloqueou a janela do Google. Permita pop-ups ou entre com seu e-mail e senha.';
  }
  return 'Não foi possível concluir a autenticação. Verifique seus dados e tente novamente.';
}

export const AuthModal: React.FC<AuthModalProps> = ({
  initialMode = 'login',
  initialRole = 'consulente',
  openProfileAfterLogin = false,
  onClose,
  onAuthValidationStart,
  onAuthValidationEnd,
  onGoToWorkWithUs,
  onAuthenticated,
}) => {
  const [role, setRole] = useState<AuthRole>(initialRole);
  const [mode, setMode] = useState<AuthMode>(
    initialRole === 'consulente' ? initialMode : 'login'
  );
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [roleRejectionReason, setRoleRejectionReason] = useState<'cartomante' | 'admin' | null>(
    null
  );

  useEffect(() => {
    setRole(initialRole);
    setMode(initialRole === 'consulente' ? initialMode : 'login');
    setErrorMsg(null);
    setInfoMsg(null);
    setRoleRejectionReason(null);
  }, [initialRole, initialMode]);

  const switchRole = (nextRole: AuthRole) => {
    setRole(nextRole);
    if (nextRole !== 'consulente' && mode === 'register') {
      setMode('login');
    }
    setErrorMsg(null);
    setInfoMsg(null);
    setRoleRejectionReason(null);
  };

  const switchMode = (nextMode: AuthMode) => {
    if (role !== 'consulente' && nextMode === 'register') {
      setMode('login');
      return;
    }
    setMode(nextMode);
    setErrorMsg(null);
    setInfoMsg(null);
    setRoleRejectionReason(null);
  };

  const verifyRoleAccess = async (signedUser: User, targetRole: AuthRole): Promise<boolean> => {
    if (targetRole === 'consulente') {
      return true;
    }

    if (targetRole === 'cartomante') {
      const snap = await getDocs(
        query(collection(db, 'cartomantes'), where('visibility', '==', 'public'))
      );
      const isLinkedCartomante = snap.docs.some((d) => d.data().ownerUid === signedUser.uid);
      if (!isLinkedCartomante) {
        await signOut(auth).catch(() => {});
        setRoleRejectionReason('cartomante');
        setErrorMsg(
          'Esta conta ainda não está vinculada como cartomante pelo Administrador. Somente contas já credenciadas podem entrar pelo acesso de Cartomante.'
        );
        return false;
      }
      return true;
    }

    // targetRole === 'admin'
    const isPrimaryAdmin =
      signedUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase() && signedUser.emailVerified;
    let hasAdminGrant = false;
    if (!isPrimaryAdmin) {
      const adminDoc = await getDoc(doc(db, 'admins', signedUser.uid)).catch(() => null);
      hasAdminGrant = Boolean(adminDoc?.exists());
    }

    if (!isPrimaryAdmin && !hasAdminGrant) {
      await signOut(auth).catch(() => {});
      setRoleRejectionReason('admin');
      setErrorMsg(
        'Esta conta não possui autorização de Administrador. Caso queira acessar sua conta pessoal, entre pelo acesso de Consulente.'
      );
      return false;
    }

    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setRoleRejectionReason(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Informe um endereço de e-mail válido.');
      return;
    }

    if (mode === 'reset') {
      setLoading(true);
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        setInfoMsg(
          `Enviamos um link de redefinição de senha para ${cleanEmail}. Confira sua caixa de entrada e spam.`
        );
      } catch (err) {
        setErrorMsg(mapFirebaseAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (password.length < 6) {
      setErrorMsg('A senha deve ter no mínimo 6 caracteres.');
      return;
    }

    if (mode === 'register') {
      if (role !== 'consulente') {
        setErrorMsg('Cadastro direto disponível apenas para contas de Consulente.');
        return;
      }
      const cleanName = displayName.trim();
      if (cleanName.length < 2) {
        setErrorMsg('Informe seu nome ou nome espiritual (mínimo de 2 caracteres).');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('A confirmação da senha não confere.');
        return;
      }

      setLoading(true);
      onAuthValidationStart?.();
      try {
        const credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(credential.user, {
          displayName: cleanName.slice(0, 120),
        });
        await credential.user.reload().catch(() => {});
        sendEmailVerification(credential.user).catch(() => {});
        onAuthValidationEnd?.();
        await onAuthenticated(credential.user, cleanName.slice(0, 120), 'consulente');
        onClose();
      } catch (err) {
        onAuthValidationEnd?.();
        setErrorMsg(mapFirebaseAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    // mode === 'login'
    setLoading(true);
    onAuthValidationStart?.();
    try {
      const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
      const allowed = await verifyRoleAccess(credential.user, role);
      if (!allowed) {
        onAuthValidationEnd?.();
        return;
      }
      onAuthValidationEnd?.();
      await onAuthenticated(credential.user, undefined, role);
      onClose();
    } catch (err) {
      onAuthValidationEnd?.();
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setRoleRejectionReason(null);
    setGoogleLoading(true);
    onAuthValidationStart?.();
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user) {
        const allowed = await verifyRoleAccess(result.user, role);
        if (!allowed) {
          onAuthValidationEnd?.();
          return;
        }
        onAuthValidationEnd?.();
        await onAuthenticated(result.user, undefined, role);
        onClose();
      } else {
        onAuthValidationEnd?.();
      }
    } catch (err) {
      onAuthValidationEnd?.();
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const busy = loading || googleLoading;
  const currentRoleMeta = ROLE_CONFIG[role];

  return (
    <div className="fixed inset-0 z-50 bg-[#241738]/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-md bg-[#FAF7F2] border border-[#E3D9EE] rounded-2xl shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-5 bg-white border-b border-[#E3D9EE] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            {role === 'admin' ? (
              <ShieldCheck className="w-5 h-5 text-[#B07D16] shrink-0" />
            ) : role === 'cartomante' ? (
              <Sparkles className="w-5 h-5 text-[#B07D16] shrink-0" />
            ) : (
              <UserIcon className="w-5 h-5 text-[#6D3EC2] shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-[#B07D16]">
                {currentRoleMeta.eyebrow}
              </p>
              <h2 className="font-display text-2xl font-semibold text-[#241738] truncate">
                {mode === 'register' && role === 'consulente'
                  ? 'Criar Conta de Consulente'
                  : mode === 'reset'
                    ? 'Recuperar Senha'
                    : currentRoleMeta.titleLogin}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de login"
            className="p-2 rounded-lg border border-[#E3D9EE] text-[#5C4D73] hover:text-[#241738] hover:border-[#6D3EC2] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {/* Role Switcher */}
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#7D6E96] mb-1.5">
              Tipo de Acesso
            </p>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#EFE9F7] rounded-lg border border-[#E3D9EE]">
              {(['consulente', 'cartomante', 'admin'] as AuthRole[]).map((item) => {
                const active = role === item;
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => switchRole(item)}
                    className={`py-2 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#241738] shadow-sm'
                        : 'text-[#5C4D73] hover:text-[#241738]'
                    }`}
                  >
                    {ROLE_CONFIG[item].label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Contextual Guidance Box */}
          <div className="rounded-xl bg-white border border-[#E3D9EE] px-4 py-3 text-xs text-[#5C4D73] leading-relaxed">
            <p>{currentRoleMeta.description}</p>
            {role === 'consulente' && openProfileAfterLogin && (
              <p className="mt-1.5 font-medium text-[#6D3EC2]">
                Após entrar, seu painel de Meu Perfil será aberto automaticamente.
              </p>
            )}
          </div>

          {role === 'consulente' && mode !== 'reset' && (
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFE9F7] rounded-lg border border-[#E3D9EE]">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`py-2 rounded-md text-xs font-medium transition-colors ${
                  mode === 'login'
                    ? 'bg-white text-[#241738] shadow-sm'
                    : 'text-[#5C4D73] hover:text-[#241738]'
                }`}
              >
                Já tenho conta (Entrar)
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`py-2 rounded-md text-xs font-medium transition-colors ${
                  mode === 'register'
                    ? 'bg-white text-[#241738] shadow-sm'
                    : 'text-[#5C4D73] hover:text-[#241738]'
                }`}
              >
                Criar Conta
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {role === 'consulente' && mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-medium text-[#241738] mb-1"
                >
                  Seu nome ou nome espiritual
                </label>
                <div className="relative">
                  <UserPlus className="w-4 h-4 text-[#8E7FA5] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-name"
                    type="text"
                    maxLength={120}
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ex.: Clara Luz"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#241738] mb-1">
                E-mail
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#8E7FA5] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seuemail@gmail.com"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="auth-password" className="text-xs font-medium text-[#241738]">
                    Senha
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-xs text-[#6D3EC2] hover:underline"
                    >
                      Esqueci minha senha
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#8E7FA5] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo de 6 caracteres"
                    className="w-full pl-10 pr-10 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8E7FA5] hover:text-[#241738]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {role === 'consulente' && mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-medium text-[#241738] mb-1"
                >
                  Confirmar senha
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#8E7FA5] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repita a senha"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm text-[#241738] placeholder:text-[#8E7FA5] focus:outline-none focus:ring-2 focus:ring-[#6D3EC2]/30"
                  />
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="text-xs text-[#9B2C2C] bg-[#FDF2F2] border border-[#F5C6CB] rounded-lg px-3.5 py-2.5 leading-relaxed space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p>{errorMsg}</p>
                </div>
                {roleRejectionReason && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => switchRole('consulente')}
                      className="px-2.5 py-1.5 rounded-md bg-white border border-[#D8CCE8] text-[11px] font-medium text-[#6D3EC2] hover:border-[#6D3EC2]"
                    >
                      Entrar como Consulente
                    </button>
                    {roleRejectionReason === 'cartomante' && onGoToWorkWithUs && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onGoToWorkWithUs();
                        }}
                        className="px-2.5 py-1.5 rounded-md bg-white border border-[#E8D5A7] text-[11px] font-medium text-[#8C5F0B] hover:border-[#B07D16]"
                      >
                        Ir para Trabalhe Conosco
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {infoMsg && (
              <p className="text-xs text-[#1C7C74] bg-[#EDF7F5] border border-[#BDE4DC] rounded-lg px-3.5 py-2.5 leading-relaxed">
                {infoMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className={`w-full py-3 rounded-lg text-white text-sm font-medium transition-colors disabled:opacity-60 ${
                role === 'consulente'
                  ? 'bg-[#6D3EC2] hover:bg-[#5B31A6]'
                  : 'bg-[#B07D16] hover:bg-[#96680F]'
              }`}
            >
              {loading
                ? role === 'consulente'
                  ? 'Processando...'
                  : 'Verificando credencial...'
                : mode === 'register' && role === 'consulente'
                  ? 'Criar Minha Conta de Consulente'
                  : mode === 'reset'
                    ? 'Enviar Link de Redefinição'
                    : `Entrar como ${currentRoleMeta.label}`}
            </button>

            {mode === 'reset' && (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full py-2 text-xs font-medium text-[#6D3EC2] hover:underline"
              >
                Voltar para o login
              </button>
            )}
          </form>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-[#E3D9EE]" />
            <span className="shrink mx-3 text-[11px] uppercase tracking-[0.14em] text-[#7D6E96]">
              ou
            </span>
            <div className="flex-grow border-t border-[#E3D9EE]" />
          </div>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg bg-white border border-[#D8CCE8] text-sm font-medium text-[#241738] hover:border-[#6D3EC2] hover:text-[#6D3EC2] transition-colors disabled:opacity-60"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current shrink-0" aria-hidden="true">
              <path d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z" />
            </svg>
            <span>
              {googleLoading
                ? 'Conectando...'
                : `Continuar com Google (${currentRoleMeta.label})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
