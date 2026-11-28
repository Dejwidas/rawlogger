@AGENTS.md

## Zasady pracy
- Naprawiaj przyczynę, nie objaw. Jeśli poprawka wymaga obejścia,
  najpierw opisz prawdziwą przyczynę i zaproponuj właściwe rozwiązanie.
- Nie duplikuj logiki: ten sam kod w dwóch miejscach → wspólna funkcja
  w `src/lib/` (np. parser serii, zapis serii).
- Logika domenowa (parsowanie, obliczenia, zapytania) w `src/lib/`,
  strony w `src/app/` tylko ją wywołują.
- Nie zostawiaj martwego kodu ani zakomentowanych fragmentów.
- Błędy z Supabase zawsze obsługuj (komunikat dla użytkownika + console.error),
  nigdy nie ignoruj po cichu.
- Przy większej zmianie najpierw krótki plan, potem kod.
