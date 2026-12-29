import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles/app.css';
import { render } from '@solidjs/web';
import { AppShell } from './app/AppShell';

const root = document.getElementById('app');
if (root) {
  render(() => <AppShell />, root);
}
