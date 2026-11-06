"use client";
import type { Bill, Firm, Party } from "@/lib/types";
import type { LedgerEntry, PartySummary } from "@/lib/calc";
import type { TradeReportData } from "@/lib/reports";
import { billQty, billSubtotal, billTotal, chargeLabel, chargeLines } from "@/lib/calc";
import { amountInWords, fmtDate, fmtDateLong, fmtTime, num } from "@/lib/format";

/** On-screen copy of the PDF (always printed on white paper). */
function Paper({ children }: { children: React.ReactNode }) {
  return <article aria-label="PDF page" className="mx-auto flex w-full max-w-[720px] flex-col gap-5 rounded-md bg-white p-6 text-[12px] text-[#151515] shadow-sm sm:p-10">{children}</article>;
}

function Head({ firm, title, no, date }: { firm: Firm; title: string; no: string; date: string }) {
  return (
    <div className="flex flex-wrap justify-between gap-4 border-b-2 border-[#151515] pb-3.5">
      <div className="flex gap-3">
        <div className="flex size-10 items-center justify-center rounded-[10px] bg-[#cc4410] text-base font-bold text-white">{firm.shortName}</div>
        <div>
          <div className="text-lg font-bold">{firm.name}</div>
          <div className="leading-relaxed text-[#4a4a4a]">{firm.business} · {firm.address}<br />{firm.phone} · Licence {firm.licenceNo}</div>
        </div>
      </div>
      <div className="text-right">
        <div className="text-sm font-bold tracking-[0.06em] text-[#b33b0b]">{title}</div>
        <div className="text-[13px] font-semibold">{no}</div>
        <div className="text-[#4a4a4a]">{date}</div>
      </div>
    </div>
  );
}

function Foot({ firm }: { firm: Firm }) {
  return (
    <div className="mt-2 flex items-end justify-between gap-4 border-t border-[#e4e4e4] pt-3.5 text-[11px] text-[#6b6b6b]">
      <span>Computer-generated document · MandiKhata</span>
      <span className="text-right text-[#151515]"><span className="mb-1 block h-6 w-36 border-b border-[#151515]" />For {firm.name}</span>
    </div>
  );
}

export function BillPaper({ bill, party, firm, summary, showBalance }: { bill: Bill; party: Party; firm: Firm; summary: PartySummary; showBalance: boolean }) {
  const total = billTotal(bill);
  const udh = bill.mode === "udhaar" ? total - (bill.paidNow ?? 0) : 0;
  const prev = bill.status === "saved" ? summary.balance - udh : summary.balance;
  return (
    <Paper>
      <Head firm={firm} title={bill.kind === "sale" ? "SALE BILL" : "PURCHASE ENTRY"} no={`${bill.no}${bill.status === "draft" ? " · DRAFT" : ""}`} date={`${fmtDateLong(bill.date)} · ${fmtTime(bill.date)}`} />
      <div className="grid grid-cols-2 gap-4">
        <div>
          <div className="text-[11px] tracking-[0.06em] text-[#6b6b6b]">{bill.kind === "sale" ? "BILLED TO" : "BOUGHT FROM"}</div>
          <div className="mt-0.5 text-sm font-bold">{party.name}</div>
          <div className="leading-relaxed text-[#4a4a4a]">{party.address ?? party.city} · {party.code}<br />{party.phone ? `+91 ${party.phone}` : ""}</div>
        </div>
        <div>
          <div className="text-[11px] tracking-[0.06em] text-[#6b6b6b]">PAYMENT</div>
          <div className="mt-0.5 text-sm font-bold">{bill.mode === "udhaar" ? `Udhaar${bill.dueDate ? ` · due ${fmtDateLong(bill.dueDate)}` : ""}` : bill.mode === "upi" ? "UPI" : "Cash"}</div>
          <div className="leading-relaxed text-[#4a4a4a]">{party.creditDays}-day terms{bill.vehicleNo ? ` · Vehicle ${bill.vehicleNo}` : ""}</div>
        </div>
      </div>
      <div className="overflow-x-auto"><table className="w-full border-collapse">
        <thead>
          <tr className="bg-[#f4f4f4] text-left">
            <th className="p-2 font-semibold">#</th><th className="p-2 font-semibold">Commodity</th><th className="p-2 text-right font-semibold">Bags</th><th className="p-2 text-right font-semibold">Qty (qtl)</th><th className="p-2 text-right font-semibold">Rate ₹</th><th className="p-2 text-right font-semibold">Amount ₹</th>
          </tr>
        </thead>
        <tbody>
          {bill.items.map((it, i) => (
            <tr key={it.id} className="border-b border-[#e4e4e4]">
              <td className="p-2">{i + 1}</td><td className="p-2">{it.commodity} {it.variety}</td><td className="p-2 text-right">{it.bags}</td><td className="p-2 text-right">{it.qty.toFixed(2)}</td><td className="p-2 text-right">{num(it.rate)}</td><td className="p-2 text-right">{num(it.qty * it.rate)}</td>
            </tr>
          ))}
          <tr><td /><td className="px-2 py-1.5 text-[#4a4a4a]" colSpan={4}>Subtotal · {billQty(bill).toFixed(2)} qtl</td><td className="px-2 py-1.5 text-right">{num(billSubtotal(bill))}</td></tr>
          {chargeLines(bill).map((c) => (
            <tr key={c.id}><td /><td className="px-2 py-1.5 text-[#4a4a4a]" colSpan={4}>{chargeLabel(c)}</td><td className="px-2 py-1.5 text-right">{c.amount < 0 ? `− ${num(-c.amount)}` : num(c.amount)}</td></tr>
          ))}
          <tr className="border-t-2 border-[#151515] text-sm font-bold"><td /><td className="px-2 py-2.5" colSpan={4}>{bill.kind === "sale" ? "Bill total" : "Payable"}</td><td className="px-2 py-2.5 text-right">₹{num(total)}</td></tr>
        </tbody>
      </table></div>
      <div className="text-[#4a4a4a]">In words: {amountInWords(total)}</div>
      {showBalance && bill.kind === "sale" && (
        <div className="flex flex-wrap gap-4">
          <div className="flex min-w-60 flex-1 flex-col gap-1.5 rounded-lg border border-[#e4e4e4] p-3">
            <div className="font-bold">Account summary</div>
            <div className="flex justify-between"><span>Previous balance</span><span>₹{num(prev)}</span></div>
            <div className="flex justify-between"><span>This bill (udhaar)</span><span>₹{num(udh)}</span></div>
            <div className="flex justify-between border-t border-[#e4e4e4] pt-1.5 font-bold"><span>Total due</span><span>₹{num(prev + udh)}</span></div>
            {summary.overdue > 0 && <div className="font-semibold text-[#b3261e]">₹{num(summary.overdue)} is past due — please pay at the earliest.</div>}
          </div>
          <div className="flex w-36 flex-col items-center gap-1.5 rounded-lg border border-[#e4e4e4] p-3">
            <div role="img" aria-label="UPI QR code placeholder" className="flex size-24 items-center justify-center rounded-md border border-dashed border-[#9a9a9a] text-[11px] text-[#6b6b6b]">UPI QR</div>
            <div className="text-center text-[11px] text-[#4a4a4a]">Pay to {firm.upiId}</div>
          </div>
        </div>
      )}
      <Foot firm={firm} />
    </Paper>
  );
}

export function StatementPaper({
  party,
  firm,
  entries,
  summary,
  period,
  broughtForward,
  closing,
}: {
  party: Party;
  firm: Firm;
  entries: LedgerEntry[];
  summary: PartySummary;
  /** Set when the statement covers a chosen date range (same as the PDF). */
  period?: { from: string; to: string };
  broughtForward?: number;
  closing?: number;
}) {
  const dr = entries.reduce((a, e) => a + e.dr, 0);
  const cr = entries.reduce((a, e) => a + e.cr, 0);
  const end = closing ?? summary.balance;
  const drcr = (n: number) => `${num(Math.abs(n))} ${n >= 0 ? "Dr" : "Cr"}`;
  const range = period
    ? period.from === period.to
      ? fmtDateLong(period.from)
      : `${fmtDateLong(period.from)} – ${fmtDateLong(period.to)}`
    : entries.length
      ? `${fmtDate(entries[0].date)} – ${fmtDate(entries[entries.length - 1].date)}`
      : "";
  return (
    <Paper>
      <Head firm={firm} title="PARTY STATEMENT" no={party.name} date={range} />
      <div>
        <div className="text-[11px] tracking-[0.06em] text-[#6b6b6b]">STATEMENT FOR</div>
        <div className="text-sm font-bold">{party.name} · {party.city}</div>
        <div className="text-[#4a4a4a]">{party.creditLimit ? `Credit limit ₹${num(party.creditLimit)} · ` : ""}Terms {party.creditDays} days</div>
      </div>
      <div className="overflow-x-auto"><table className="w-full border-collapse">
        <thead><tr className="bg-[#f4f4f4] text-left"><th className="p-2 font-semibold">Date</th><th className="p-2 font-semibold">Voucher</th><th className="p-2 font-semibold">Particulars</th><th className="p-2 text-right font-semibold">Dr ₹</th><th className="p-2 text-right font-semibold">Cr ₹</th><th className="p-2 text-right font-semibold">Balance ₹</th></tr></thead>
        <tbody>
          {broughtForward !== undefined && period && (
            <tr className="border-b border-[#e4e4e4] bg-[#fafafa]"><td className="p-2">{fmtDate(period.from)}</td><td className="p-2">—</td><td className="p-2 font-semibold">Balance brought forward</td><td /><td /><td className="p-2 text-right font-semibold">{drcr(broughtForward)}</td></tr>
          )}
          {!entries.length && <tr><td colSpan={6} className="p-4 text-center text-[#6b6b6b]">No entries in this period.</td></tr>}
          {entries.map((e) => (
            <tr key={e.id} className="border-b border-[#e4e4e4]"><td className="p-2">{fmtDate(e.date)}</td><td className="p-2">{e.voucher}</td><td className="p-2">{e.particulars}</td><td className="p-2 text-right">{e.dr ? num(e.dr) : ""}</td><td className="p-2 text-right">{e.cr ? num(e.cr) : ""}</td><td className="p-2 text-right font-semibold">{num(Math.abs(e.balance))} {e.balance >= 0 ? "Dr" : "Cr"}</td></tr>
          ))}
          <tr className="border-t-2 border-[#151515] text-[13px] font-bold"><td className="p-2.5" colSpan={3}>Closing balance{period ? ` on ${fmtDate(period.to)}` : ""}</td><td className="p-2.5 text-right">{num(dr)}</td><td className="p-2.5 text-right">{num(cr)}</td><td className="p-2.5 text-right">{drcr(end)}</td></tr>
        </tbody>
      </table></div>
      <div className="-mb-1 text-[11px] tracking-[0.06em] text-[#6b6b6b]">AGEING OF CURRENT DUES</div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {[["0–15 days", summary.aging.b0], ["16–30 days", summary.aging.b16], ["31–60 days", summary.aging.b31], ["60+ days", summary.aging.b60]].map(([l, v]) => (
          <div key={l as string} className="rounded-lg border border-[#e4e4e4] p-2.5"><div className="text-[#6b6b6b]">{l}</div><div className="font-bold">₹{num(v as number)}</div></div>
        ))}
      </div>
      <Foot firm={firm} />
    </Paper>
  );
}

export function ReportPaper({ firm, data }: { firm: Firm; data: TradeReportData }) {
  const sale = data.kind === "sale";
  const single = data.days === 1;
  const share = (v: number) => (data.total ? Math.round((v / data.total) * 100) : 0);
  const period = single ? fmtDateLong(data.from) : `${fmtDateLong(data.from)} – ${fmtDateLong(data.to)}`;
  const stats: [string, string][] = sale
    ? [[`Sales · ${data.count} bills`, `₹${num(data.total)}`], [`Purchase · ${data.otherCount}`, `₹${num(data.otherTotal)}`], ["Gross margin", `₹${num(data.margin)}`], ["Aadhat earned", `₹${num(data.aadhat)}`]]
    : [[`Purchase · ${data.count} entries`, `₹${num(data.total)}`], ["Quantity arrived", `${num(data.qty)} qtl`], ["Average rate", data.qty ? `₹${num(Math.round(data.total / data.qty))}/qtl` : "—"], [`Sales · ${data.otherCount}`, `₹${num(data.otherTotal)}`]];
  return (
    <Paper>
      <Head firm={firm} title={`${single ? "DAILY " : ""}${sale ? "SALES" : "PURCHASE"} REPORT`} no={period} date={`${data.count} ${sale ? "sale bills" : "purchase entries"}${single ? "" : ` · ${data.days} days`}`} />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {stats.map(([l, v]) => (
          <div key={l} className="rounded-lg bg-[#f4f4f4] p-2.5"><div className="text-[#6b6b6b]">{l}</div><div className="text-[15px] font-bold">{v}</div></div>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="font-bold">By account</div>
        <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-[#eeeeee]"><span className="bg-[#151515]" style={{ width: `${share(data.cash)}%` }} /><span className="bg-[#cc4410]" style={{ width: `${share(data.upi)}%` }} /><span className="bg-[#f7b08f]" style={{ width: `${share(data.udhaar)}%` }} /></div>
        <div className="flex flex-wrap justify-between gap-2"><span>Cash ₹{num(data.cash)} ({share(data.cash)}%)</span><span>UPI ₹{num(data.upi)} ({share(data.upi)}%)</span><span>Udhaar ₹{num(data.udhaar)} ({share(data.udhaar)}%)</span></div>
      </div>
      <div className="overflow-x-auto"><table className="w-full border-collapse">
        <thead><tr className="bg-[#f4f4f4] text-left"><th className="p-2 font-semibold">Commodity</th><th className="p-2 text-right font-semibold">{sale ? "Qty sold" : "Qty bought"}</th><th className="p-2 text-right font-semibold">Avg rate ₹</th><th className="p-2 text-right font-semibold">{sale ? "Sales" : "Purchase"} ₹</th></tr></thead>
        <tbody>
          {data.byCommodity.map((c) => (
            <tr key={c.commodity} className="border-b border-[#e4e4e4]"><td className="p-2">{c.commodity}</td><td className="p-2 text-right">{num(c.qty)} qtl</td><td className="p-2 text-right">{num(c.qty ? Math.round(c.amount / c.qty) : 0)}</td><td className="p-2 text-right font-semibold">{num(c.amount)}</td></tr>
          ))}
        </tbody>
      </table></div>
      <div className="overflow-x-auto"><table className="w-full border-collapse">
        <thead><tr className="bg-[#f4f4f4] text-left"><th className="p-2 font-semibold">{sale ? "Buyer" : "Kisan / party"}</th><th className="p-2 text-right font-semibold">{sale ? "Bills" : "Entries"}</th><th className="p-2 text-right font-semibold">Qty</th><th className="p-2 text-right font-semibold">Amount ₹</th></tr></thead>
        <tbody>
          {data.byParty.map((r) => (
            <tr key={r.party} className="border-b border-[#e4e4e4]"><td className="p-2">{r.party}</td><td className="p-2 text-right">{r.count}</td><td className="p-2 text-right">{num(r.qty)} qtl</td><td className="p-2 text-right font-semibold">{num(r.amount)}</td></tr>
          ))}
        </tbody>
      </table></div>
      <div className="overflow-x-auto"><table className="w-full border-collapse">
        <thead><tr className="bg-[#f4f4f4] text-left"><th className="p-2 font-semibold">{single ? "Time" : "Date · time"}</th><th className="p-2 font-semibold">{sale ? "Bill" : "Entry"}</th><th className="p-2 font-semibold">Party</th><th className="p-2 font-semibold">Items</th><th className="p-2 font-semibold">Account</th><th className="p-2 text-right font-semibold">Amount ₹</th></tr></thead>
        <tbody>
          {!data.bills.length && <tr><td colSpan={6} className="p-4 text-center text-[#6b6b6b]">No {sale ? "sale bills" : "purchase entries"} in this period.</td></tr>}
          {data.bills.map((b) => (
            <tr key={b.no} className="border-b border-[#e4e4e4]"><td className="p-2 whitespace-nowrap">{single ? b.time : `${fmtDate(b.day)} ${b.time}`}</td><td className="p-2">{b.no}</td><td className="p-2">{b.party}</td><td className="p-2">{b.items}</td><td className="p-2">{b.mode}</td><td className="p-2 text-right">{num(b.amount)}</td></tr>
          ))}
          <tr className="border-t-2 border-[#151515] text-[13px] font-bold"><td className="p-2.5" colSpan={5}>Total · {data.count} {sale ? "bills" : "entries"} · {num(data.qty)} qtl</td><td className="p-2.5 text-right">{num(data.total)}</td></tr>
        </tbody>
      </table></div>
      {data.drafts > 0 && <div className="text-[#4a4a4a]">{data.drafts} draft {sale ? "bill(s)" : "entry(ies)"} not included until they are confirmed.</div>}
      <Foot firm={firm} />
    </Paper>
  );
}
