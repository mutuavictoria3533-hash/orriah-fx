export function accountId(account) {
  return (
    account?.account_id ||
    account?.id ||
    account?.accountId ||
    ""
  );
}

export function accountType(account) {
  const value =
    account?.account_type ||
    account?.type ||
    account?.mode ||
    "";
  return String(value).toLowerCase().includes("real")
    ? "real"
    : "demo";
}

export function selectValidAccount(
  accounts,
  storedAccountId,
  preferredType = "demo"
) {
  const list = Array.isArray(accounts) ? accounts : [];
  const validIds = new Set(
    list
      .filter(account =>
        account?.status === undefined ||
        account.status === "active"
      )
      .map(accountId)
      .filter(Boolean)
  );

  if (
    storedAccountId &&
    validIds.has(storedAccountId)
  ) {
    return storedAccountId;
  }

  const preferred = list.find(
    account =>
      accountType(account) === preferredType &&
      (account?.status === undefined ||
        account.status === "active")
  );
  const fallback =
    preferred ||
    list.find(
      account =>
        accountType(account) === "demo" &&
        (account?.status === undefined ||
          account.status === "active")
    ) ||
    list.find(
      account =>
        account?.status === undefined ||
        account.status === "active"
    );

  return fallback ? accountId(fallback) : "";
}
