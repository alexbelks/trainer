# Trainer v2 server

V2 начинается с универсального файлового хранилища. На первом этапе сервер
создаёт SQLite-схему и проверяет доступность базы. Клиент и синхронизация пока
не подключены к v1.

## Blob-модель

`blobs` хранит только неизменяемые содержимое файлов. Идентификатором является
SHA-256 содержимого. Путь файла, подписки и события будут храниться в отдельных
таблицах.

```text
blobs
  hash            TEXT PRIMARY KEY -- sha256 hex, lowercase
  size_bytes      INTEGER NOT NULL
  media_type      TEXT              -- например application/json
  created_at      INTEGER NOT NULL  -- Unix milliseconds
  verified_at     INTEGER NOT NULL  -- когда содержимое проверено по hash
```

Файл blob на диске будет лежать по вычисляемому пути, поэтому отдельный
`storage_path` в таблице не нужен:

```text
/data/blobs/ab/cd/<sha256>
```

`blobs` не содержит имя файла и путь. Один blob может использоваться несколькими
файлами.

