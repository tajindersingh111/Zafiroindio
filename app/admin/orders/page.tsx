"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  PageShell, PageHeader, DataTable, Pagination, SearchBar, FilterSelect,
  StatusBadge, Column, ConfirmDialog, Btn, LoadingSpinner, useToast, ItemThumbs,
} from "@/components/admin/Shared";

interface Order {
  id: string; orderNumber: string; customerName: string; customerEmail: string;
  total: number; status: string; paymentMethod: string; type: string;
  createdAt: string; items: { quantity: number; name: string; image?: string }[];
  trackingNumber?: string; courierName?: string;
}

const STATUS_OPTIONS = [
  { label: "Pending Payment", value: "pending_payment" },
  { label: "Processing", value: "processing" },
  { label: "Shipped", value: "shipped" },
  { label: "On Hold", value: "on_hold" },
  { label: "Completed", value: "completed" },
  { label: "Cancelled", value: "cancelled" },
  { label: "Failed", value: "failed" },
  { label: "Refunded", value: "refunded" },
];

const PAYMENT_OPTIONS = [
  { label: "COD", value: "cod" },
  { label: "UPI", value: "upi" },
  { label: "Card", value: "card" },
  { label: "Net Banking", value: "netbanking" },
  { label: "Wallet", value: "wallet" },
];

const TYPE_OPTIONS = [
  { label: "Retail", value: "retail" },
  { label: "B2B", value: "b2b" },
];

/** Orders that will never ship: cancelled by the team or the shopper, or the payment failed. */
const CANCELLED = new Set(["cancelled", "failed", "payment_failed"]);

function fmt(n: number) { return "₹" + n.toLocaleString("en-IN"); }
function fmtDate(s: string) {
  const d = new Date(s);
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}
/** The hour an order came in, so two orders on the same day can be told apart at a glance. */
function fmtTime(s: string) {
  const d = new Date(s);
  return isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
}

export default function OrdersPage() {
  const router = useRouter();
  const { addToast } = useToast();

  const [orders, setOrders] = useState<Order[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [type, setType] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), pageSize: "15" });
    if (search) params.set("search", search);
    if (status) params.set("status", status);
    if (paymentMethod) params.set("paymentMethod", paymentMethod);
    if (type) params.set("type", type);
    const res = await fetch(`/api/admin/orders?${params}`);
    const data = await res.json();
    setOrders(data.orders ?? []);
    setTotal(data.total ?? 0);
    setTotalPages(data.totalPages ?? 1);
    setLoading(false);
  }, [page, search, status, paymentMethod, type]);

  useEffect(() => { fetchOrders(); }, [fetchOrders]);
  useEffect(() => { setPage(1); }, [search, status, paymentMethod, type]);

  async function handleBulkStatusUpdate() {
    if (!bulkStatus || !selectedIds.length) return;
    await Promise.all(selectedIds.map((id) => fetch(`/api/admin/orders/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: bulkStatus }) })));
    addToast(`Updated ${selectedIds.length} order(s) to ${bulkStatus}.`);
    setSelectedIds([]); setBulkStatus("");
    fetchOrders();
  }

  async function handleBulkCancel() {
    await Promise.all(selectedIds.map((id) => fetch(`/api/admin/orders/${id}`, { method: "DELETE" })));
    addToast(`${selectedIds.length} order(s) archived.`, "warning");
    setSelectedIds([]); setConfirmDelete(false);
    fetchOrders();
  }

  const columns: Column<Order>[] = [
    { key: "orderNumber", label: "Order #", render: (o) => <span className="font-mono text-xs text-indigo font-semibold">{o.orderNumber}</span> },
    { key: "customerName", label: "Customer", render: (o) => (
      <div><p className="text-sm font-medium text-ink">{o.customerName}</p><p className="text-xs text-stone">{o.customerEmail}</p></div>
    )},
    { key: "items", label: "Items", render: (o) => <ItemThumbs items={o.items} /> },
    { key: "total", label: "Total", render: (o) => <span className="font-semibold text-ink">{fmt(o.total)}</span> },
    { key: "paymentMethod", label: "Payment", render: (o) => <span className="text-xs uppercase text-stone">{o.paymentMethod}</span> },
    { key: "type", label: "Type", render: (o) => <StatusBadge status={o.type} /> },
    { key: "status", label: "Status", render: (o) => <StatusBadge status={o.status} /> },
    {
      key: "createdAt",
      label: "Date & time",
      render: (o) => (
        <span className="text-xs text-stone whitespace-nowrap">
          {fmtDate(o.createdAt)}
          <span className="block text-[11px] text-stone/70">{fmtTime(o.createdAt)}</span>
        </span>
      ),
    },
    {
      key: "actions", label: "Actions", render: (o) => (
        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          <button onClick={() => router.push(`/admin/orders/${o.id}`)} className="text-xs font-medium text-indigo hover:underline px-2 py-1 rounded bg-indigo/5">View</button>
          {o.trackingNumber ? (
            <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-emerald-900/10 text-emerald-800 dark:text-emerald-300 border border-emerald-800/20">
              AWB: {o.trackingNumber}
            </span>
          ) : (
            <button
              onClick={async () => {
                if (!window.confirm(`Book a courier for ${o.orderNumber} on ShipMozo (your courier priority, else the cheapest)? This charges your ShipMozo wallet.`)) return;
                const res = await fetch("/api/shipments/create", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ orderId: o.id })
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                  addToast(`${o.orderNumber}: ${data.shipment.courierName}, AWB ${data.shipment.trackingNumber}`);
                  fetchOrders();
                } else {
                  addToast(data.error || "Failed to dispatch order.", "error");
                }
              }}
              className="text-[11px] font-semibold text-white bg-madder hover:bg-madder/90 px-2.5 py-1 rounded transition-colors"
            >
              🚀 Dispatch
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <PageShell>
      <PageHeader
        title="Orders"
        subtitle={`${total} orders total`}
        action={
          <div className="flex items-center gap-2">
            <Btn variant="secondary" onClick={fetchOrders} size="sm">Refresh</Btn>
            <Btn size="sm" onClick={() => router.push("/admin/orders/new")}>+ Add order</Btn>
          </div>
        }
      />

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <SearchBar value={search} onChange={setSearch} placeholder="Search order #, customer…" className="w-64" />
        <FilterSelect value={status} onChange={setStatus} options={STATUS_OPTIONS} placeholder="All statuses" />
        <FilterSelect value={paymentMethod} onChange={setPaymentMethod} options={PAYMENT_OPTIONS} placeholder="All payment methods" />
        <FilterSelect value={type} onChange={setType} options={TYPE_OPTIONS} placeholder="Retail + B2B" />
      </div>

      {/* Bulk actions */}
      {selectedIds.length > 0 && (
        <div className="flex items-center gap-3 bg-indigo/10 border border-indigo/20 rounded-sm px-4 py-3">
          <span className="text-sm font-medium text-indigo">{selectedIds.length} selected</span>
          <FilterSelect value={bulkStatus} onChange={setBulkStatus} options={STATUS_OPTIONS} placeholder="Change status to…" />
          <Btn size="sm" onClick={handleBulkStatusUpdate} disabled={!bulkStatus}>Apply</Btn>
          <Btn size="sm" variant="danger" onClick={() => setConfirmDelete(true)}>Archive</Btn>
          <button onClick={() => setSelectedIds([])} className="text-xs text-stone hover:text-ink ml-auto">Clear selection</button>
        </div>
      )}

      {loading ? <LoadingSpinner /> : (
        <>
          <DataTable
            columns={columns}
            rows={orders}
            onRowClick={(o) => router.push(`/admin/orders/${o.id}`)}
            rowClassName={(o) => (CANCELLED.has(o.status) ? "bg-red-50 hover:bg-red-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/60" : "")}
            selectedIds={selectedIds}
            onSelectAll={(checked) => setSelectedIds(checked ? orders.map((o) => o.id) : [])}
            onSelectRow={(id, checked) => setSelectedIds((prev) => checked ? [...prev, id] : prev.filter((x) => x !== id))}
            emptyMessage="No orders found. Try adjusting your filters."
          />
          <Pagination page={page} totalPages={totalPages} onPage={setPage} />
        </>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Archive orders?"
        message={`This will archive ${selectedIds.length} order(s) by setting them to Cancelled. Financial records are preserved.`}
        confirmLabel="Archive"
        danger
        onConfirm={handleBulkCancel}
        onCancel={() => setConfirmDelete(false)}
      />
    </PageShell>
  );
}
