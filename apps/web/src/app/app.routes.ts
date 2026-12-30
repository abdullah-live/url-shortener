import { Routes } from '@angular/router';
import { LinksPage } from './pages/links-page';
import { LoginPage } from './pages/login-page';
import { PrivacyPage } from './pages/privacy-page';
import { RegisterPage } from './pages/register-page';
import { StatsPage } from './pages/stats-page';
import { StatusPage } from './pages/status-page';
import { signedIn, signedOut } from './services/auth.guards';

export const routes: Routes = [
  {
    path: '',
    title: 'My links · Shortline',
    pathMatch: 'full',
    component: LinksPage,
    canActivate: [signedIn],
  },
  {
    path: 'links/:code',
    title: 'Statistics · Shortline',
    component: StatsPage,
    canActivate: [signedIn],
  },
  { path: 'login', title: 'Sign in · Shortline', component: LoginPage, canActivate: [signedOut] },
  {
    path: 'register',
    title: 'Create account · Shortline',
    component: RegisterPage,
    canActivate: [signedOut],
  },
  { path: 'privacy', title: 'Privacy · Shortline', component: PrivacyPage },
  { path: 'status', title: 'System status · Shortline', component: StatusPage },
  { path: '**', redirectTo: '' },
];
