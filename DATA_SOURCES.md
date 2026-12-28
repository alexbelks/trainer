# Источники данных

## Частотность английских слов

Порядок слов подготовлен из пользовательского файла `wordFrequency.xlsx`, содержащего выборку COCA с сайта [wordfrequency.info](https://www.wordfrequency.info/). Одинаковые леммы с разными частями речи объединены, их частоты сложены, затем слова отсортированы по убыванию частоты.

Для определения частотной позиции новых пользовательских слов используется локальный файл `word-frequency-index.json`, подготовленный библиотекой [wordfreq](https://github.com/rspeer/wordfreq) 3.1.1. Код wordfreq распространяется по Apache-2.0; включённые наборы данных требуют сохранения атрибуции и в том числе распространяются по CC BY-SA 4.0. Полные сведения об источниках и лицензиях приведены в [NOTICE wordfreq](https://github.com/rspeer/wordfreq/blob/master/NOTICE.md). Связи словоформ с леммами взяты из листа `wordForms` пользовательского файла `wordFrequency.xlsx`.

Индекс пересобирается скриптом `build_word_index.py`: первым аргументом передаётся путь к `wordFrequency.xlsx`, вторым — путь к итоговому JSON.

## Англо-русские переводы

Основной источник переводов — [English-Russian Statistical Dictionary from 20M parallel corpus](https://huggingface.co/datasets/KvaytG/en-ru-statistical-dict-20m-corpus), лицензия Apache 2.0. Для каждого слова сохранены наиболее вероятные варианты перевода.

Пропуски дополнены данными [FreeDict English–Russian](https://freedict.org/), лицензия CC BY-SA 4.0. Производная часть набора данных, основанная на FreeDict, распространяется на условиях CC BY-SA 4.0.
