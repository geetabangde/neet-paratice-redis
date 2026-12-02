import type { PaymentForm } from "@/lib/studentContent";

// Sends the browser to PayU's payment page. PayU takes the order as a form that is POSTed to its page, so a hidden form is made
// and sent. The form comes from this site's backend, already signed (the price cannot be changed here), and has no card details:
// the student types those on PayU's page only.
export function goToPayu(payment: PaymentForm): void {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = payment.action;
  form.style.display = "none";
  for (const [name, value] of Object.entries(payment.fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}
