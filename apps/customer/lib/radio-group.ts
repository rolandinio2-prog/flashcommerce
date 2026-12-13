import type { KeyboardEvent } from "react";

/**
 * Keyboard behaviour of a WAI-ARIA radio group made of buttons with role="radio":
 * arrows move to the previous/next option (wrapping) and select it, Home/End go to the ends.
 * Put `onKeyDown={radioGroupKeys}` on the role="radiogroup" element and `tabIndex={radioTabIndex(...)}`
 * on each option, so Tab enters the group once, on the selected option.
 */
export function radioGroupKeys(event: KeyboardEvent<HTMLElement>) {
  const radios = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([disabled])'));
  const current = radios.indexOf(document.activeElement as HTMLElement);
  if (current < 0 || radios.length < 2) return;
  let next: number;
  switch (event.key) {
    case "ArrowRight":
    case "ArrowDown":
      next = (current + 1) % radios.length;
      break;
    case "ArrowLeft":
    case "ArrowUp":
      next = (current - 1 + radios.length) % radios.length;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = radios.length - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  radios[next].focus();
  radios[next].click();
}

/** 0 for the selected option (or the first one when nothing is selected yet), -1 for the rest. */
export function radioTabIndex(checked: boolean, index: number, anyChecked: boolean) {
  return checked || (!anyChecked && index === 0) ? 0 : -1;
}
