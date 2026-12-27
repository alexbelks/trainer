# Источники данных

## Частотность английских слов

Порядок слов подготовлен из пользовательского файла `wordFrequency.xlsx`, содержащего выборку COCA с сайта [wordfrequency.info](https://www.wordfrequency.info/). Одинаковые леммы с разными частями речи объединены, их частоты сложены, затем слова отсортированы по убыванию частоты.

## Англо-русские переводы

Основной источник переводов — [English-Russian Statistical Dictionary from 20M parallel corpus](https://huggingface.co/datasets/KvaytG/en-ru-statistical-dict-20m-corpus), лицензия Apache 2.0. Для каждого слова сохранены наиболее вероятные варианты перевода.

Пропуски дополнены данными [FreeDict English–Russian](https://freedict.org/), лицензия CC BY-SA 4.0. Производная часть набора данных, основанная на FreeDict, распространяется на условиях CC BY-SA 4.0.
