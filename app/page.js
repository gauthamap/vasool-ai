
"use client";

import { useState } from "react";
import { AuthGate, SignOutButton } from "./auth-gate";

const customers = [
  {
    name: "Arun Enterprises",
    initials: "AE",
    invoices: 5,
    outstanding: 50000,
    overdue: 38000,
    eligible: 30000,
    committed: 0,
    status: "Ready for call",
    nextAction: "3 eligible invoices",
  },
  {
    name: "Kumar Traders",
    initials: "KT",
    invoices: 1,
    outstanding: 32000,
    overdue: 32000,
    eligible: 0,
    committed: 32000,
    status: "Committed",
    nextAction: "Expected 30 Dec",
  },
  {
    name: "Metro Distributors",
    initials: "MD",
    invoices: 1,
    outstanding: 48000,
    overdue: 48000,
    eligible: 0,
    committed: 0,
    status: "Disputed",
    nextAction: "Human review required",
  },
  {
    name: "Sri Balaji Stores",
    initials: "SB",
    invoices: 1,
    outstanding: 8500,
    overdue: 8500,
    eligible: 8500,
    committed: 0,
    status: "Ready for call",
    nextAction: "1 eligible invoice",
  },
];

const aging = [
  { label: "Not due", amount: 12000 },
  { label: "1–7 days", amount: 21500 },
  { label: "8–14 days", amount: 105000 },
  { label: "15+ days", amount: 0 },
];

const formatMoney = (amount) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);

function Dashboard() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");

  const outstanding = customers.reduce(
    (total, customer) => total + customer.outstanding, 0
  );

  const overdue = customers.reduce(
    (total, customer) => total + customer.overdue, 0
  );

  const committed = customers.reduce(
    (total, customer) => total + customer.committed, 0
  );

  const attention = customers.filter(
    (customer) => customer.status === "Disputed"
  );

  const eligible = customers.filter(
    (customer) => customer.eligible > 0
  );

  const visibleCustomers = customers.filter(
    (customer) =>
      customer.name.toLowerCase().includes(search.toLowerCase()) &&
      (filter === "All" || customer.status === filter)
  );

  const metrics = [
    {
      label: "Total outstanding",
      value: formatMoney(outstanding),
      detail: "Across all customers",
      tone: "neutral",
    },
    {
      label: "Overdue balance",
      value: formatMoney(overdue),
      detail: "Past invoice due date",
      tone: "warning",
    },
    {
      label: "Payment commitments",
      value: formatMoney(committed),
      detail: "Expected payments",
      tone: "success",
    },
    {
      label: "Needs attention",
      value: attention.length,
      detail: "Requires human intervention",
      tone: "danger",
    },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">V</span>
          <strong>vasool AI</strong>
        </div>

        <div className="workspace">
          Sri Lakshmi Packaging
        </div>

        <nav className="navigation" aria-label="Main navigation">
          <a className="nav-item active" href="#overview">
            Overview
          </a>
          <a className="nav-item" href="#collections">
            Customers and invoices
          </a>
          <a className="nav-item" href="#agent">
            AI collections
          </a>
          <a className="nav-item" href="#attention">
            Needs attention
          </a>
        </nav>

        <div className="sidebar-footer">
          <span className="avatar">SL</span>
          <div>
            <strong>Accounts team</strong>
            <small>Demo workspace</small>
          </div>
        </div>
      </aside>

      <main className="main-content" id="overview">
        <header className="topbar">
          <span>Workspace / Collections</span>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
            }}
          >
            <span className="demo-label">Demo data</span>
            <SignOutButton />
          </div>
        </header>

        <div className="page-content">
          <div className="page-heading">
            <div>
              <h1>Collections overview</h1>
              <p>28 December 2026</p>
            </div>

            <a className="primary-button" href="#collections">
              View collections
            </a>
          </div>

          <section className="metrics-grid" aria-label="Collection metrics">
            {metrics.map((metric) => (
              <article
                className={"metric-card " + metric.tone}
                key={metric.label}
              >
                <span>{metric.label}</span>
                <strong className="metric-value">
                  {metric.value}
                </strong>
                <small>{metric.detail}</small>
              </article>
            ))}
          </section>

          <div className="overview-grid">
            <section className="panel">
              <div className="panel-heading">
                <h2>Outstanding by aging</h2>
                <p>Invoice balance by days overdue</p>
              </div>

              <div className="aging-chart">
                {aging.map((bucket) => (
                  <div className="aging-row" key={bucket.label}>
                    <span>{bucket.label}</span>

                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{
                          width: (bucket.amount / 105000 * 100) + "%",
                        }}
                      />
                    </div>

                    <strong>{formatMoney(bucket.amount)}</strong>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel agent-panel" id="agent">
              <div className="panel-heading">
                <h2>AI collection queue</h2>
                <p>Customers eligible for a follow-up</p>
              </div>

              <div className="agent-number">
                {eligible.length}
              </div>

              <p>Customers ready for an AI call</p>

              <strong>
                {formatMoney(
                  eligible.reduce(
                    (total, customer) => total + customer.eligible, 0
                  )
                )} eligible for collection
              </strong>

              <div className="agent-status">
                Voice integration pending
              </div>
            </section>
          </div>

          <section className="panel" id="collections">
            <div className="panel-heading">
              <h2>Collection workspace</h2>
              <p>Track balances and upcoming actions by customer.</p>
            </div>

            <div className="table-toolbar">
              <input
                className="search-input"
                aria-label="Search customers"
                placeholder="Search customers..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />

              <select
                className="status-filter"
                aria-label="Filter collection status"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              >
                <option>All</option>
                <option>Ready for call</option>
                <option>Committed</option>
                <option>Disputed</option>
              </select>
            </div>

            <div className="table-wrapper">
              <table className="collection-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Invoices</th>
                    <th>Outstanding</th>
                    <th>Eligible balance</th>
                    <th>Status</th>
                    <th>Next action</th>
                  </tr>
                </thead>

                <tbody>
                  {visibleCustomers.map((customer) => (
                    <tr key={customer.name}>
                      <td>
                        <div className="customer-name">
                          <span className="avatar">
                            {customer.initials}
                          </span>
                          <strong>{customer.name}</strong>
                        </div>
                      </td>

                      <td>{customer.invoices}</td>
                      <td>{formatMoney(customer.outstanding)}</td>
                      <td>{formatMoney(customer.eligible)}</td>

                      <td>
                        <span
                          className={
                            "status " +
                            customer.status
                              .toLowerCase()
                              .replaceAll(" ", "-")
                          }
                        >
                          {customer.status}
                        </span>
                      </td>

                      <td>{customer.nextAction}</td>
                    </tr>
                  ))}

                  {visibleCustomers.length === 0 && (
                    <tr>
                      <td colSpan={6}>
                        No matching customers found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel" id="attention">
            <div className="panel-heading">
              <h2>Needs attention</h2>
              <p>Exceptions requiring your accounts team.</p>
            </div>

            {attention.map((customer) => (
              <div className="attention-item" key={customer.name}>
                <div>
                  <strong>{customer.name}</strong>
                  <p>Invoice amount disputed by customer</p>
                </div>

                <strong>
                  {formatMoney(customer.outstanding)}
                </strong>
              </div>
            ))}
          </section>
        </div>
      </main>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <AuthGate>
      <Dashboard />
    </AuthGate>
  );
}
