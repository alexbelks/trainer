# Pet API v1

Pet API скрывает внутренние blobs, пути файлов, подписки и манифесты. Он включается
переменной окружения `TRAINER_PET_API_TOKEN` (допустимо также `PET_API_TOKEN`).

Каждый запрос должен содержать:

```http
Authorization: Bearer <token>
```

## Колоды

```text
GET    /api/pet/v1/decks
POST   /api/pet/v1/decks
GET    /api/pet/v1/decks/{slug}
PATCH  /api/pet/v1/decks/{slug}
DELETE /api/pet/v1/decks/{slug}
GET    /api/pet/v1/decks/{slug}/settings
PATCH  /api/pet/v1/decks/{slug}/settings
```

Создание колоды:

```json
{
  "slug": "angl",
  "name": "Английский",
  "description": "Базовые слова",
  "settings": {
    "showFirst": "front",
    "answerMode": "front-for-back"
  }
}
```

## Карточки

```text
GET    /api/pet/v1/decks/{slug}/cards
POST   /api/pet/v1/decks/{slug}/cards
GET    /api/pet/v1/decks/{slug}/cards/{id}
PATCH  /api/pet/v1/decks/{slug}/cards/{id}
DELETE /api/pet/v1/decks/{slug}/cards/{id}
PATCH  /api/pet/v1/decks/{slug}/cards/{id}/settings
POST   /api/pet/v1/decks/{slug}/cards/reorder
```

Карточка требует `front` и `back`. `position` необязателен: без него карточка
добавляется в конец. Позиция может быть дробной, например `12.5`.

```json
{
  "front": "form",
  "back": "форма · вид",
  "position": 12.5,
  "showFirst": "front",
  "answerMode": "front-for-back",
  "srsEnabled": true
}
```

После изменения сервер сам сохраняет объект как blob, обновляет подписку, события
и манифест. Питомцу не нужно знать файловую реализацию.
