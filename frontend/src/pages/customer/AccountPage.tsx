import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { apiClient } from "../../api/client";
import { createAddress, listAddresses } from "../../api/addresses";
import { useAuthStore } from "../../store/auth.store";
import type { User } from "../../types/auth";
import type { Address } from "../../types/order";
import { createWalletTopUp, getMyWallet } from "../../api/wallet";
import { formatVnd } from "../../lib/format";

export function AccountPage() {
  const user = useAuthStore((s) => s.user)!,
    qc = useQueryClient(),
    navigate = useNavigate();
  const [editing, setEditing] = useState<Address | null>(null),
    [showForm, setShowForm] = useState(false);
  const { data: addresses } = useQuery({
    queryKey: ["addresses"],
    queryFn: listAddresses,
    enabled: user.role === "CUSTOMER",
  });
  const { data: wallet } = useQuery({
    queryKey: ["wallet"],
    queryFn: getMyWallet,
    enabled: user.role === "CUSTOMER",
  });
  const topUpMutation = useMutation({
    mutationFn: createWalletTopUp,
    onSuccess: ({ payUrl }) => window.location.assign(payUrl),
  });
  const mutation = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["addresses"] }),
  });
  const input = "w-full rounded border border-slate-300 px-3 py-2 text-sm",
    button =
      "rounded bg-brand px-4 py-2 text-sm text-white disabled:opacity-50";
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold">Tài khoản của tôi</h1>
      <form
        className="space-y-3 surface p-5"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          mutation.mutate(async () => {
            const { data } = await apiClient.patch<User>("/auth/profile", {
              fullName: f.get("fullName"),
              phone: f.get("phone"),
            });
            useAuthStore
              .getState()
              .setAuth(data, useAuthStore.getState().accessToken!);
          });
        }}
      >
        <h2 className="font-semibold">Thông tin cá nhân</h2>
        <p className="text-sm text-slate-500">{user.email}</p>
        <label className="block text-sm">
          Họ và tên
          <input
            name="fullName"
            className={input}
            defaultValue={user.fullName}
            required
            minLength={2}
          />
        </label>
        <label className="block text-sm">
          Điện thoại
          <input
            name="phone"
            className={input}
            defaultValue={user.phone ?? ""}
          />
        </label>
        <button className={button} disabled={mutation.isPending}>
          Lưu thông tin
        </button>
      </form>
      {user.role === "CUSTOMER" && (
        <section id="wallet" className="scroll-mt-28 space-y-4 surface p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold">Ví sàn</h2>
              <p className="text-sm text-slate-500">
                Dùng số dư để thanh toán đơn hàng hoặc nhận tiền hoàn trả.
              </p>
            </div>
            <strong className="text-lg text-brand">
              {formatVnd(Number(wallet?.balance ?? 0))}
            </strong>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <form
              className="space-y-2 rounded-xl bg-slate-50 p-4"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                topUpMutation.mutate(Number(form.get("amount")));
              }}
            >
              <h3 className="font-medium">Nạp qua ZaloPay Sandbox</h3>
              <label className="block text-xs text-slate-500">
                Số tiền (10.000đ – 50.000.000đ)
                <input
                  required
                  type="number"
                  name="amount"
                  min={10000}
                  max={50000000}
                  step={1000}
                  defaultValue={50000}
                  className={`${input} mt-1 bg-white`}
                />
              </label>
              <button className={button} disabled={topUpMutation.isPending}>
                {topUpMutation.isPending ? "Đang tạo giao dịch..." : "Nạp ví bằng ZaloPay"}
              </button>
              {topUpMutation.error && (
                <p className="text-xs text-red-600">
                  {(topUpMutation.error as any).response?.data?.message ?? "Không tạo được giao dịch nạp ví"}
                </p>
              )}
            </form>
            <div className="space-y-2 rounded-xl bg-amber-50 p-4">
              <h3 className="font-medium">Rút qua ZaloPay Sandbox</h3>
              <p className="text-xs text-slate-600">
                Chưa bật vì tài khoản hiện chưa có cấu hình ZaloPay Chi hộ. Chức năng này cần bộ payment ID, khóa ký và khóa RSA riêng; App ID/Key thanh toán không đủ.
              </p>
              <button disabled className="rounded bg-slate-300 px-4 py-2 text-sm text-slate-600">
                Rút tiền chưa khả dụng
              </button>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Tiền hoàn đơn đã được admin duyệt và tiền nạp sandbox đều có thể dùng thanh toán đơn. Giao dịch ZaloPay chỉ cộng ví sau khi callback hoặc truy vấn xác nhận thành công.
          </p>
          <div className="divide-y divide-slate-100">
            {wallet?.transactions.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-3 py-2 text-sm"
              >
                <span>
                  {entry.description}
                  <span className="block text-xs text-slate-400">
                    {new Date(entry.createdAt).toLocaleString("vi-VN")}
                  </span>
                </span>
                <span
                  className={
                    Number(entry.amount) >= 0
                      ? "font-medium text-emerald-700"
                      : "font-medium text-slate-700"
                  }
                >
                  {Number(entry.amount) > 0 ? "+" : ""}
                  {formatVnd(Number(entry.amount))}
                </span>
              </div>
            ))}
            {!wallet?.transactions.length && (
              <p className="py-3 text-sm text-slate-400">
                Chưa có giao dịch ví.
              </p>
            )}
          </div>
        </section>
      )}
      <form
        className="space-y-3 surface p-5"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          mutation.mutate(async () => {
            await apiClient.post("/auth/password", {
              currentPassword: f.get("current"),
              newPassword: f.get("new"),
            });
            useAuthStore.getState().clearAuth();
            navigate("/login");
          });
        }}
      >
        <h2 className="font-semibold">Đổi mật khẩu</h2>
        <input
          aria-label="Mật khẩu hiện tại"
          type="password"
          name="current"
          autoComplete="current-password"
          required
          className={input}
          placeholder="Mật khẩu hiện tại"
        />
        <input
          aria-label="Mật khẩu mới"
          type="password"
          name="new"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={72}
          className={input}
          placeholder="Mật khẩu mới (ít nhất 8 ký tự)"
        />
        <p className="text-xs text-slate-500">
          Sau khi đổi mật khẩu, các phiên đăng nhập cũ sẽ hết hiệu lực.
        </p>
        <button className={button} disabled={mutation.isPending}>
          Đổi mật khẩu
        </button>
      </form>
      {user.role === "CUSTOMER" && (
        <section className="space-y-3 surface p-5">
          <h2 className="font-semibold">Sổ địa chỉ</h2>
          {addresses?.map((a) => (
            <div key={a.id} className="rounded border p-3 text-sm">
              <p>
                {a.recipientName} · {a.phone}{" "}
                {a.isDefault && <span className="text-brand">· Mặc định</span>}
              </p>
              <p className="text-slate-500">
                {a.line}, {a.city}
              </p>
              <div className="mt-2 flex gap-3">
                <button
                  onClick={() => {
                    setEditing(a);
                    setShowForm(true);
                  }}
                  className="text-brand"
                >
                  Sửa
                </button>
                <button
                  onClick={() =>
                    mutation.mutate(() =>
                      apiClient.delete(`/addresses/${a.id}`),
                    )
                  }
                  className="text-red-600"
                >
                  Xóa
                </button>
                {!a.isDefault && (
                  <button
                    onClick={() =>
                      mutation.mutate(() =>
                        apiClient.patch(`/addresses/${a.id}`, {
                          isDefault: true,
                        }),
                      )
                    }
                  >
                    Đặt mặc định
                  </button>
                )}
              </div>
            </div>
          ))}
          <button
            className="text-brand"
            onClick={() => {
              setEditing(null);
              setShowForm(true);
            }}
          >
            + Thêm địa chỉ
          </button>
          {showForm && (
            <form
              key={editing?.id ?? "new"}
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const payload = {
                  recipientName: String(f.get("recipientName")),
                  phone: String(f.get("phone")),
                  line: String(f.get("line")),
                  city: String(f.get("city")),
                };
                mutation.mutate(async () => {
                  if (editing)
                    await apiClient.patch(`/addresses/${editing.id}`, payload);
                  else await createAddress(payload);
                  setShowForm(false);
                });
              }}
            >
              {(["recipientName", "phone", "line", "city"] as const).map(
                (field) => (
                  <input
                    key={field}
                    name={field}
                    defaultValue={editing?.[field] ?? ""}
                    required
                    minLength={field === "phone" ? 8 : field === "line" ? 4 : 2}
                    className={input}
                    placeholder={
                      {
                        recipientName: "Người nhận",
                        phone: "Điện thoại",
                        line: "Số nhà, đường, phường/xã",
                        city: "Tỉnh/thành phố",
                      }[field]
                    }
                  />
                ),
              )}
              <button className={button} disabled={mutation.isPending}>
                Lưu địa chỉ
              </button>
            </form>
          )}
        </section>
      )}
      {mutation.error && (
        <p className="text-red-600">
          {(mutation.error as any).response?.data?.message ??
            "Thao tác thất bại"}
        </p>
      )}
      {mutation.isSuccess && <p className="text-green-700">Đã cập nhật</p>}
    </div>
  );
}
