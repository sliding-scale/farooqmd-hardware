import { useQuery } from "../../lib/localApi";
import { useSearchParams } from "react-router-dom";
import { BankAccountsTab } from "./BankAccountsTab";
import { CashInHandTab } from "./CashInHandTab";
import { financeApi } from "./financeApi";

export function FinancePage() {
  const overview = useQuery(financeApi.overview, {});
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "cash" ? "cash" : "banks";

  function selectTab(next: "banks" | "cash") {
    setParams(next === "cash" ? { tab: "cash" } : {}, { replace: true });
  }

  return (
    <div>
      <div className="inline-flex rounded-xl bg-slate-100 p-1">
        <TabButton active={tab === "banks"} onClick={() => selectTab("banks")}>
          Bank Accounts
        </TabButton>
        <TabButton active={tab === "cash"} onClick={() => selectTab("cash")}>
          Cash in Hand
        </TabButton>
      </div>
      <div className="mt-5">
        {tab === "banks" ? <BankAccountsTab overview={overview} /> : <CashInHandTab overview={overview} />}
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-lg px-4 py-2 text-sm font-medium ${
        active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
      }`}
    >
      {children}
    </button>
  );
}
