import { useState } from "react";
import { apiClient } from "../api/client";
export function ImageUpload({
  onUpload,
  acceptVideo = false,
}: {
  onUpload: (url: string) => void;
  acceptVideo?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <div className="text-xs">
      <label className="inline-block cursor-pointer rounded border border-slate-300 bg-white px-3 py-2">
        {busy
          ? "Đang tải tệp..."
          : `Tải ${acceptVideo ? "ảnh/video" : "ảnh"} từ máy (tối đa ${acceptVideo ? "20MB" : "2MB"})`}
        <input
          className="hidden"
          type="file"
          accept={
            acceptVideo
              ? "image/jpeg,image/png,image/webp,video/mp4,video/webm"
              : "image/jpeg,image/png,image/webp"
          }
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setError("");
            const maxBytes = acceptVideo ? 20 * 1024 * 1024 : 2 * 1024 * 1024;
            if (file.size > maxBytes) {
              setError(`Tệp vượt quá ${acceptVideo ? "20MB" : "2MB"}`);
              return;
            }
            setBusy(true);
            try {
              const form = new FormData();
              form.append("file", file);
              const { data } = await apiClient.post<{
                url: string;
                mimeType: string;
              }>("/media", form);
              onUpload(
                data.mimeType.startsWith("video/")
                  ? `${data.url}#video`
                  : data.url,
              );
            } catch (err: any) {
              setError(err.response?.data?.message ?? "Không tải được ảnh");
            } finally {
              setBusy(false);
              e.target.value = "";
            }
          }}
        />
      </label>
      {error && <p className="mt-1 text-red-600">{error}</p>}
    </div>
  );
}
