import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth/AuthProvider'
import { RedirectIfAuthed, RequireAuth } from './auth/guards'
import { AppLayout } from './components/AppLayout'
import { Alert } from './components/ui'
import { supabaseConfigured } from './lib/supabase'
import { AdminAuditPage, AdminDashboardPage, AdminIntegrationsPage, AdminLinksPage, AdminUsersPage } from './pages/admin/Admin'
import { DashboardPage } from './pages/app/Dashboard'
import { AssistantPage, InboxPage } from './pages/app/Inbox'
import { MODULES } from './modules/config'
import { ModulePage } from './modules/ModulePage'
import { NutritionPage } from './modules/nutrition/NutritionPage'
import { HealthPage } from './modules/health/HealthPage'
import { ExercisePage } from './modules/wellness/ExercisePage'
import { ProAgendaPage, ProFinancePage } from './pages/pro/ProAgenda'
import { ProOnboardingPage } from './pages/pro/Onboarding'
import { AchievementsPage } from './pages/app/Achievements'
import { MyConsultationsPage } from './pages/app/MyConsultations'
import { CallProvider, VideoCallPage } from './pages/VideoCall'
import { FinancePage } from './modules/finance/FinancePage'
import { CyclePage } from './modules/cycle/CyclePage'
import { PsychPage } from './modules/psych/PsychPage'
import { MyProfessionalsPage } from './pages/app/Professionals'
import { SettingsPage } from './pages/app/Settings'
import { BecomeProfessionalPage, ProClientDetailPage, ProClientsPage, ProDashboardPage, ProProfilePage } from './pages/pro/Pro'
import { AcceptInvitePage, ForgotPasswordPage, LoginPage, ResetPasswordPage, SignupPage } from './pages/public/Auth'
import { WelcomePage } from './pages/app/Welcome'
import { LandingPage, LegalPage, ProfessionalsCatalogPage } from './pages/public/Landing'
import { PricingPage } from './pages/public/Pricing'
import { MysticPage } from './modules/mystic/MysticPage'
import { SuggestionsPage, AdminSuggestionsPage } from './pages/app/Suggestions'
import { AdminPricingPage } from './pages/admin/Pricing'
import { AgendaPage } from './modules/agenda/AgendaPage'
import { MemoriesPage } from './modules/memories/MemoriesPage'
import { StudiesPage } from './modules/studies/StudiesPage'
import { SharedRecipePage } from './pages/public/SharedRecipe'


export default function App() {
  if (!supabaseConfigured) {
    return (
      <div className="mx-auto max-w-lg p-8">
        <Alert>Configuração ausente: defina VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY (veja apps/web/.env.example).</Alert>
      </div>
    )
  }
  return (
    <AuthProvider>
      <BrowserRouter>
        <CallProvider>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/profissionais" element={<ProfessionalsCatalogPage />} />
          <Route path="/receita/:token" element={<SharedRecipePage />} />
          <Route path="/privacidade" element={<LegalPage kind="privacidade" />} />
          <Route path="/termos" element={<LegalPage kind="termos" />} />
          <Route path="/precos" element={<PricingPage />} />
          <Route path="/entrar" element={<RedirectIfAuthed><LoginPage /></RedirectIfAuthed>} />
          <Route path="/cadastro" element={<RedirectIfAuthed><SignupPage /></RedirectIfAuthed>} />
          <Route path="/esqueci-a-senha" element={<ForgotPasswordPage />} />
          <Route path="/nova-senha" element={<RequireAuth><ResetPasswordPage /></RequireAuth>} />
          <Route path="/convite/:token" element={<AcceptInvitePage />} />
          <Route path="/bem-vindo" element={<RequireAuth><WelcomePage /></RequireAuth>} />

          <Route path="/app" element={<RequireAuth><AppLayout area="app" /></RequireAuth>}>
            <Route index element={<DashboardPage />} />
            <Route path="caixa-de-entrada" element={<InboxPage />} />
            <Route path="assistente" element={<AssistantPage />} />
            {Object.values(MODULES).filter((m) => m.key !== 'nutricao' && m.key !== 'saude' && m.key !== 'exercicios' && m.key !== 'psicanalise' && m.key !== 'ciclo' && m.key !== 'financas' && m.key !== 'agenda' && m.key !== 'memorias' && m.key !== 'estudos').map((m) => <Route key={m.key} path={m.key} element={<ModulePage key={m.key} config={m} />} />)}
            <Route path="nutricao" element={<NutritionPage />} />
            <Route path="saude" element={<HealthPage />} />
            <Route path="exercicios" element={<ExercisePage />} />
            <Route path="psicanalise" element={<PsychPage />} />
            <Route path="ciclo" element={<CyclePage />} />
            <Route path="mistico" element={<MysticPage />} />
            <Route path="sugestoes" element={<SuggestionsPage />} />
            <Route path="financas" element={<FinancePage />} />
            <Route path="agenda" element={<AgendaPage />} />
            <Route path="memorias" element={<MemoriesPage />} />
            <Route path="estudos" element={<StudiesPage />} />
            <Route path="consulta/:id" element={<VideoCallPage />} />
            <Route path="consultas" element={<MyConsultationsPage />} />
            <Route path="profissionais" element={<MyProfessionalsPage />} />
            <Route path="configuracoes" element={<SettingsPage />} />
            <Route path="conquistas" element={<AchievementsPage />} />
            <Route path="sou-profissional" element={<BecomeProfessionalPage />} />
          </Route>

          <Route path="/pro" element={<RequireAuth role="professional"><AppLayout area="pro" /></RequireAuth>}>
            <Route index element={<ProDashboardPage />} />
            <Route path="implantar" element={<ProOnboardingPage />} />
            <Route path="implantar/:clientId" element={<ProOnboardingPage />} />
            <Route path="clientes" element={<ProClientsPage />} />
            <Route path="clientes/:clientId" element={<ProClientDetailPage />} />
            <Route path="agenda" element={<ProAgendaPage />} />
            <Route path="financeiro" element={<ProFinancePage />} />
            <Route path="consulta/:id" element={<VideoCallPage />} />
            <Route path="perfil" element={<ProProfilePage />} />
          </Route>

          <Route path="/admin" element={<RequireAuth role="admin"><AppLayout area="admin" /></RequireAuth>}>
            <Route index element={<AdminDashboardPage />} />
            <Route path="usuarios" element={<AdminUsersPage />} />
            <Route path="vinculos" element={<AdminLinksPage />} />
            <Route path="catalogo" element={<AdminPricingPage />} />
            <Route path="integracoes" element={<AdminIntegrationsPage />} />
            <Route path="auditoria" element={<AdminAuditPage />} />
            <Route path="sugestoes" element={<AdminSuggestionsPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </CallProvider>
      </BrowserRouter>
    </AuthProvider>
  )
}
