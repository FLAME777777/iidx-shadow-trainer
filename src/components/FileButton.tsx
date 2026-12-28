/** JSON ファイルを1つ選ぶボタン */
export function FileButton({ label, onFile, primary }: { label: string; onFile: (file: File) => void; primary?: boolean }) {
  return (
    <label className={`btn btn-sm ${primary ? 'btn-primary' : ''}`}>
      {label}
      <input
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = '';
        }}
      />
    </label>
  );
}
