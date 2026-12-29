/* A clicked button counts as :focus-visible once any key is pressed, so ask when it gets the focus. */
let reachedByKey = false;

if (typeof document !== 'undefined') {
  document.addEventListener('focusin', (e) => {
    reachedByKey = e.target instanceof Element && e.target.matches(':focus-visible');
  });
}

/** True when Space should press the focused button: it was reached with the keyboard, not clicked. */
export function spacePressesFocused(): boolean {
  return reachedByKey && document.activeElement?.matches('button, a') === true;
}
