export interface ElementOptions {
  className?: string;
  text?: string;
}

export function createElement<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  options: ElementOptions = {},
  children: readonly Node[] = [],
): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  if (options.className) {
    element.className = options.className;
  }
  if (options.text !== undefined) {
    element.textContent = options.text;
  }
  element.append(...children);
  return element;
}

export function createButton(className: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = createElement('button', { className, text: label });
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}
