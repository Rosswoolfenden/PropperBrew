/**
 * After a submit that failed validation: link each field to its error (aria-describedby, so it's
 * read out with the field) and move focus to the first invalid field, so keyboard and screen-reader
 * users hear what's wrong and sighted users at the bottom of a long form see it. Runs after React
 * has drawn the errors. Works on any form that marks fields with aria-invalid and shows errors in a
 * `.field-error` inside the field's `.field`.
 */
export function showFormErrors(form: HTMLFormElement | null) {
  requestAnimationFrame(() => {
    if (!form?.isConnected) return;
    form.querySelectorAll<HTMLElement>(".field").forEach((field, i) => {
      const control = field.querySelector<HTMLElement>("input, select, textarea");
      if (!control) return;
      const error = field.querySelector<HTMLElement>(".field-error");
      if (error) {
        error.id ||= `${control.id || control.getAttribute("name") || "field"}-error-${i}`;
        control.setAttribute("aria-describedby", error.id);
      } else {
        control.removeAttribute("aria-describedby");
      }
    });
    const first = form.querySelector<HTMLElement>('[aria-invalid="true"]') ?? form.querySelector<HTMLElement>(".field-error");
    if (first) {
      first.scrollIntoView({ block: "center" });
      first.focus({ preventScroll: true });
    }
  });
}
