import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { confirmZaloPayReturn } from "../../api/payments";

type Result = {
  success: boolean;
  orderId: string;
  walletTopUp?: boolean;
  pending?: boolean;
  message?: string;
};

export function PaymentZaloPayReturnPage() {
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const values = Object.fromEntries(params.entries());
    confirmZaloPayReturn(values)
      .then((value) => {
        setResult(value);
        if (value.walletTopUp) {
          void queryClient.invalidateQueries({ queryKey: ["wallet"] });
        }
      })
      .catch((err: any) =>
        setError(
          err.response?.data?.message ??
            "Chưa đối chiếu được kết quả thanh toán. Hãy kiểm tra trạng thái trong đơn hàng.",
        ),
      );
  }, [params, queryClient]);

  return (
    <section className="mx-auto max-w-xl surface p-6 text-center">
      <h1 className="mb-3 text-xl font-semibold">Kết quả thanh toán ZaloPay</h1>
      {!result && !error && <p>Đang xác minh giao dịch với ZaloPay...</p>}
      {result && (
        <>
          <p className={result.success ? "text-emerald-700" : "text-amber-700"}>
            {result.success
              ? result.walletTopUp
                ? "Tiền nạp đã được cộng vào ví sàn."
                : "Thanh toán đã được xác nhận."
              : result.pending
                ? "Giao dịch đang được xử lý. Trạng thái đơn sẽ được cập nhật khi ZaloPay phản hồi."
                : "ZaloPay chưa xác nhận thanh toán thành công."}
          </p>
          <Link className="mt-4 inline-block text-brand underline" to={result.walletTopUp ? "/account#wallet" : `/orders/${result.orderId}`}>
            {result.walletTopUp ? "Quay lại ví sàn" : "Xem đơn hàng"}
          </Link>
        </>
      )}
      {error && <p className="text-red-700">{error}</p>}
      {error && <Link className="mt-4 inline-block text-brand underline" to="/orders">Xem đơn hàng của tôi</Link>}
    </section>
  );
}
