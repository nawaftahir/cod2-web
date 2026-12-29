import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles/app.css';
import { render } from '@solidjs/web';
import { App } from './App';

const root = document.getElementById('app');
if (root) {
  render(() => <App />, root);
}
