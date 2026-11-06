import Link from "next/link";
import { ArrowRight, BarChart3, Banknote, BookOpen, Bell, FileText, History, Mic, Package, Search, Share2, ShieldCheck, Smartphone, Truck, Users, Wallet, CreditCard, Pencil } from "lucide-react";
import { Logo } from "@/components/common/logo";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { VoiceDemo } from "./voice-demo";

const ACCOUNTS = [
  { icon: Banknote, name: "Cash", text: "Cash book with opening, every bill and payment, and closing balance for the day." },
  { icon: Smartphone, name: "UPI", text: "UPI receipts with reference numbers, matched to bills and parties." },
  { icon: Wallet, name: "Udhaar", text: "Credit with due dates, aging and reminders — Munim warns before you give more." },
];
const FEATURES = [
  { icon: Mic, title: "Voice agent", text: "Bills, payments and questions in Hindi, English or Hinglish.", href: "/dashboard" },
  { icon: FileText, title: "Bills by voice or form", text: "Sale and purchase bills with aadhat, charges and edit history.", href: "/bills/new" },
  { icon: Pencil, title: "Edit by bill number", text: "“MB-1037 ka rate 5650 kar do” — every change is logged.", href: "/bills" },
  { icon: Users, title: "Debtors & creditors", text: "Who owes you, whom you owe, overdue first.", href: "/debtors" },
  { icon: BookOpen, title: "Party khata", text: "Full ledger, aging and statement PDF for every party.", href: "/parties" },
  { icon: CreditCard, title: "Account ledgers", text: "Cash, UPI and udhaar books for any day.", href: "/ledgers" },
  { icon: Truck, title: "Transportation", text: "Truck trips on a live delivery line.", href: "/transport" },
  { icon: Package, title: "Stock & rates", text: "Commodity stock and today’s mandi rates.", href: "/stock" },
  { icon: BarChart3, title: "Reports", text: "Daily sales, P&L, GST and aging reports as PDF.", href: "/reports" },
  { icon: Share2, title: "WhatsApp sharing", text: "Bills, reminders and statements ready to send.", href: "/share" },
  { icon: History, title: "Activity log", text: "Every action, by voice or hand, in order.", href: "/activity" },
  { icon: Search, title: "Search everything", text: "Parties, bills, trucks and pages with Ctrl K.", href: "/dashboard" },
];
const FAQ = [
  ["Does Munim save anything without asking?", "No. Munim makes a draft and asks you to confirm before a bill or payment is saved. You can turn this on or off in settings."],
  ["Can I work without voice?", "Yes. Every task has a form — new bill, payment, party, transport, stock — and the voice agent is optional."],
  ["How does WhatsApp sending work?", "Munim makes the PDF and opens the party’s WhatsApp chat with the message ready. You tap Send yourself, so nothing goes out by mistake."],
  ["Which languages does it understand?", "Hindi, English and mixed Hinglish, including mandi words like udhaar, bhav, quintal and aadhat."],
  ["Will it work on my phone?", "Yes. The app works in the browser on phone and computer, with dark and light themes."],
];

export function HomeView() {
  return (
    <div className="min-h-dvh bg-shell text-foreground">
      <header className="sticky top-0 z-30 border-b border-border/60 bg-shell/85 backdrop-blur">
        <nav aria-label="Main" className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Logo href="/" />
          <div className="hidden items-center gap-6 text-sm text-foreground/80 md:flex">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#how" className="hover:text-foreground">How it works</a>
            <a href="#whatsapp" className="hover:text-foreground">PDF & WhatsApp</a>
            <a href="#faq" className="hover:text-foreground">FAQ</a>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button variant="ghost" asChild className="hidden sm:inline-flex"><Link href="/login">Log in</Link></Button>
            <Button asChild><Link href="/signup">Start free</Link></Button>
          </div>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-[1200px] items-center gap-10 px-4 pt-14 pb-16 sm:px-6 lg:grid-cols-[1.1fr_1fr]">
          <div className="flex flex-col gap-6">
            <span className="w-fit rounded-full bg-accent px-3 py-1.5 text-[13px] font-medium text-brand-text">Voice-first khata for mandi traders</span>
            <h1 className="text-[40px] leading-[1.05] font-bold tracking-tight sm:text-[56px]">Mandi ka hisaab,<br /><span className="text-brand-text">ab bol ke.</span></h1>
            <p className="max-w-xl text-lg leading-relaxed text-foreground/75">Say the bill, Munim writes it. Check any party’s outstanding, send PDFs on WhatsApp and see today’s sales — with your voice or with simple forms.</p>
            <div className="flex flex-wrap gap-3">
              <Button size="lg" asChild><Link href="/signup">Create your khata <ArrowRight /></Link></Button>
              <Button size="lg" variant="outline" asChild><Link href="/login">Log in</Link></Button>
            </div>
            <div className="flex flex-wrap gap-5 text-[13px] text-muted-foreground"><span>Cash · UPI · Udhaar</span><span>Hindi · English · Hinglish</span><span>Confirm before save</span></div>
          </div>
          <VoiceDemo />
        </section>

        <section aria-labelledby="acc-h" className="mx-auto max-w-[1200px] px-4 pb-16 sm:px-6">
          <h2 id="acc-h" className="mb-5 text-2xl font-bold tracking-tight">Three accounts, always balanced</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {ACCOUNTS.map((a) => (
              <div key={a.name} className="rounded-[24px] bg-card p-6">
                <span className="flex size-11 items-center justify-center rounded-2xl bg-accent text-brand-text"><a.icon className="size-5" /></span>
                <h3 className="mt-4 text-lg font-semibold">{a.name}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{a.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="features" aria-labelledby="feat-h" className="mx-auto max-w-[1200px] scroll-mt-20 px-4 pb-16 sm:px-6">
          <h2 id="feat-h" className="text-2xl font-bold tracking-tight">Everything the gaddi needs</h2>
          <p className="mt-1.5 text-muted-foreground">Each card opens that screen in your khata.</p>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <Link key={f.title} href={f.href} className="group rounded-[22px] bg-card p-5 transition-colors hover:bg-accent/60">
                <f.icon className="size-5 text-brand-text" />
                <h3 className="mt-3 font-semibold">{f.title}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{f.text}</p>
                <span className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-brand-text opacity-0 transition-opacity group-hover:opacity-100">Open <ArrowRight className="size-3.5" /></span>
              </Link>
            ))}
          </div>
        </section>

        <section id="how" aria-labelledby="how-h" className="scroll-mt-20 bg-[#161616] py-16 text-white">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
            <h2 id="how-h" className="text-2xl font-bold tracking-tight">How it works</h2>
            <ol className="mt-8 grid gap-6 md:grid-cols-4">
              {[["Tap the mic", "Or press the Munim button on any screen."], ["Say the task", "“Ramesh ko 40 quintal gehun udhaar.”"], ["Check the panel", "The AI panel shows the bill, the party’s balance and dues."], ["Confirm", "Save, print or send it on WhatsApp."]].map(([t, s], i) => (
                <li key={t} className="rounded-[22px] bg-white/5 p-5">
                  <span className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-bold">{i + 1}</span>
                  <h3 className="mt-4 font-semibold">{t}</h3>
                  <p className="mt-1 text-sm text-[#bdbdbd]">{s}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="whatsapp" aria-labelledby="wa-h" className="mx-auto grid max-w-[1200px] scroll-mt-20 items-center gap-10 px-4 py-16 sm:px-6 lg:grid-cols-2">
          <div>
            <h2 id="wa-h" className="text-2xl font-bold tracking-tight">PDF and WhatsApp, built in</h2>
            <p className="mt-3 leading-relaxed text-foreground/75">View or download any bill, party statement or sales report as a PDF. Say “bill WhatsApp kar do” and Munim opens the party’s chat with the message ready — you just tap Send.</p>
            <ul className="mt-5 flex flex-col gap-2.5 text-sm">
              {["Bills with aadhat, charges and amount in words", "Statements with aging for payment reminders", "Daily sales report for partners or the CA"].map((x) => <li key={x} className="flex items-center gap-2.5"><span className="size-1.5 rounded-full bg-primary" />{x}</li>)}
            </ul>
            <Button className="mt-6" variant="outline" asChild><Link href="/signup">Create your khata</Link></Button>
          </div>
          <div className="rounded-[28px] bg-card p-6">
            <div className="rounded-2xl bg-[#e7ddd3] p-4 dark:bg-[#1f2c33]">
              <div className="ml-auto max-w-[85%] rounded-xl bg-[#d9fdd3] p-3 text-[13px] text-[#151515] shadow-sm dark:bg-[#005c4b] dark:text-white">
                <div className="mb-2 flex items-center gap-2 rounded-lg bg-black/5 p-2 dark:bg-white/10"><FileText className="size-5 text-primary" /><span className="font-medium">MB-1036.pdf</span></div>
                Namaste Ramesh ji, aapka bill attach hai. Kripya samay par bhugtan karein. Dhanyavaad.
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between text-[13px] text-muted-foreground"><span>Opened by Munim</span><span className="font-semibold text-foreground">You tap Send</span></div>
          </div>
        </section>

        <section aria-labelledby="trust-h" className="mx-auto max-w-[1200px] px-4 pb-16 sm:px-6">
          <h2 id="trust-h" className="sr-only">Why traders trust it</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {[[ShieldCheck, "Confirm before save", "Nothing is saved or sent without your yes."], [History, "Full edit history", "Every rate or quantity change keeps the old value."], [Bell, "Smart alerts", "Overdue udhaar, credit limits and low stock."]].map(([Icon, t, s]) => {
              const I = Icon as typeof ShieldCheck;
              return (
                <div key={t as string} className="flex gap-4 rounded-[22px] bg-card p-5">
                  <I className="mt-0.5 size-5 shrink-0 text-success" />
                  <div><h3 className="font-semibold">{t as string}</h3><p className="mt-1 text-sm text-muted-foreground">{s as string}</p></div>
                </div>
              );
            })}
          </div>
        </section>

        <section id="faq" aria-labelledby="faq-h" className="mx-auto max-w-[820px] scroll-mt-20 px-4 pb-16 sm:px-6">
          <h2 id="faq-h" className="mb-4 text-2xl font-bold tracking-tight">Questions</h2>
          <Accordion type="single" collapsible className="rounded-[22px] bg-card px-5">
            {FAQ.map(([q, a]) => (
              <AccordionItem key={q} value={q}>
                <AccordionTrigger>{q}</AccordionTrigger>
                <AccordionContent className="text-muted-foreground">{a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>

        <section className="mx-auto max-w-[1200px] px-4 pb-16 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-6 rounded-[32px] bg-primary p-8 text-white sm:p-10">
            <div><h2 className="text-3xl font-bold tracking-tight">Start your voice khata today</h2><p className="mt-2 text-white/85">Set up your firm in a few minutes.</p></div>
            <div className="flex flex-wrap gap-3">
              <Button size="lg" variant="ink" asChild><Link href="/signup">Create account</Link></Button>
              <Button size="lg" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/10" asChild><Link href="/login">Log in</Link></Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/60">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-4 py-6 text-[13px] text-muted-foreground sm:px-6">
          <Logo href="/" />
          <div className="flex gap-5"><Link href="/login">Log in</Link><Link href="/signup">Sign up</Link><Link href="/reports">Reports</Link><Link href="/settings">Settings</Link></div>
          <span>© 2026 MandiKhata</span>
        </div>
      </footer>
    </div>
  );
}
