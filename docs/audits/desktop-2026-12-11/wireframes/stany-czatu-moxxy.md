# Stany czatu Moxxy

| Rozmowa | Warianty w makiecie | Odpowiednik w Moxxy |
|---|---|---|
| Release readiness | Zwykła wymiana, zwinięte Steps z narzędziami, listą plików i diffem | [Transcript](../../../../apps/desktop/src/chat/Transcript.tsx), [Workbench](../../../../apps/desktop/src/shell/Workbench.tsx) |
| Agent response | Odpowiedź z nagłówkiem, cytatem, tabelą, kodem, linkiem, plikiem i obrazem. Kopiowanie i akcje odpowiedzi. Rozwijane kroki z parametrami i wynikami narzędzi oraz diffem zmienionych plików | [BlockView](../../../../apps/desktop/src/chat/blocks/BlockView.tsx), [MarkdownBody](../../../../apps/desktop/src/chat/MarkdownBody.tsx), [ActionRow](../../../../apps/desktop/src/chat/blocks/ActionRow.tsx), [ToolBlock](../../../../apps/desktop/src/chat/blocks/ToolBlock.tsx), [FileDiffBlock](../../../../apps/desktop/src/chat/blocks/FileDiffBlock.tsx) |
| Live run & queue | Jeden aktualizowany komentarz, zwinięte Steps z historią komunikatów, pisana odpowiedź, Stop i kolejka wiadomości | [WorkGroupView](../../../../apps/desktop/src/chat/WorkGroupView.tsx), [StreamingAssistant](../../../../apps/desktop/src/chat/blocks/StreamingAssistant.tsx), [QueuedChip](../../../../apps/desktop/src/chat/composer/QueuedChip.tsx) |
| Errors & recovery | Błąd narzędzia, timeout agenta, ponowienie z wynikiem, przekroczony limit, przerwanie i brak odpowiedzi | [EventBlockView](../../../../apps/desktop/src/chat/blocks/EventBlockView.tsx), [ToolBlock](../../../../apps/desktop/src/chat/blocks/ToolBlock.tsx) |
| Approvals & questions | Zgoda lub odmowa dla konkretnego wywołania, osobne pytanie agenta z własną odpowiedzią użytkownika, zapis decyzji w wątku | [AskCard](../../../../apps/desktop/src/chat/ask/AskCard.tsx), [QuestionCard](../../../../apps/desktop/src/chat/ask/QuestionCard.tsx), [AnsweredQuestionBlock](../../../../apps/desktop/src/chat/blocks/AnsweredQuestionBlock.tsx) |
| Plan & subagents | Grupa subagentów z wynikiem, błędem i zadaniem pozostającym w tle. Karta planu z akcjami, wynik trybu Goal i runda Research | [SubagentGroupView](../../../../apps/desktop/src/chat/blocks/SubagentGroupView.tsx), [SubagentView](../../../../apps/desktop/src/chat/blocks/SubagentView.tsx), [ModeOutcomeCard](../../../../apps/desktop/src/chat/modes/ModeOutcomeCard.tsx) |
| Background tasks | Wiersze uruchomienia przez harmonogram, webhook, workflow i checkpoint. Wznowienie przez agenta po zakończeniu zadania. Pasek nad polem pisania i szczegóły w Agents | [TriggerBlock](../../../../apps/desktop/src/chat/blocks/TriggerBlock.tsx), [BackgroundWorkBar](../../../../apps/desktop/src/chat/composer/BackgroundWorkBar.tsx), [AgentsPane](../../../../apps/desktop/src/shell/surfaces/agents/AgentsPane.tsx) |
| Composer & voice | Pole pisania, załącznik, skróty `/` i `@`, akcja w historii, kompaktowanie, głos i jego błąd, Env Share, sterowanie komputerem, model i zużycie | [Composer](../../../../apps/desktop/src/chat/Composer.tsx), [VoicePresenceRail](../../../../apps/desktop/src/voice-call/VoicePresenceRail.tsx), [EnvShareCard](../../../../apps/desktop/src/chat/ask/EnvShareCard.tsx), [ComputerControlStrip](../../../../apps/desktop/src/computer-control/ComputerControlStrip.tsx) |
| History & connection | Doczytywanie historii, ładowanie sesji, rozłączenie i ponowne połączenie, komunikat o wersji agenta i pusty czat | [ChatSurface](../../../../apps/desktop/src/chat/ChatSurface.tsx), [HistoryLoadStatus](../../../../apps/desktop/src/chat/HistoryLoadStatus.tsx), [EmptyState](../../../../apps/desktop/src/chat/chat-surface/EmptyState.tsx), [useAgentCliNotice](../../../../apps/desktop/src/chat/useAgentCliNotice.ts) |

## Zasady układu

- Zaokrąglone boczne panele mają wspólną górną i dolną krawędź oraz symetryczny odstęp od okna. Nagłówek jest częścią kolumny czatu.
- Nagłówki trzech kolumn mają wspólną oś. Focus mode jest dostępny z nagłówka i przez ⌘⇧M. Ukrywa oba boczne panele, a wyłączenie przywraca poprzedni układ. Ikona przy prawej krawędzi nagłówka otwiera Work panel, który pokazuje nazwy narzędzi we własnych zakładkach.
- Statusy subagentów w czacie i panelu używają tych samych ikon obok tekstu.

- Odpowiedź i wynik zostają w rozmowie. Ślad pracy, wywołania narzędzi i szczegóły subagenta rozwijają się pod wierszem, którego dotyczą.
- Zgoda, pytanie, kolejka i bieżąca praca w tle są przy polu pisania. Zamknięte decyzje i zdarzenia powrotu trafiają do historii.
- Błąd zachowuje treść wcześniejszych kroków. Kolor uzupełnia etykietę stanu i akcję naprawczą.
- Prawy panel ma sześć zakładek. W Agents najbliższa zaplanowana praca ma własną kartę, a zadania w tle pokazują status w wierszu. Szczegóły i akcje zadania są w rozwinięciu. Plik prowadzi do Files, a zmiana do Diff.
- Model & usage otwiera wybór dostawcy, a następnie listę jego modeli z wyszukiwarką. Suwak Effort ma tylko poziomy obsługiwane przez wybrany model. Przy tej samej rozmowie pozostają dostępne przełącznik Fast dla wspieranych modeli i przykładowy Context window. Use model zapisuje wybór dla rozmowy w makiecie.
- Przejścia wykorzystują zmianę przezroczystości i krótki ruch. Przy ograniczonym ruchu tekst odpowiedzi pojawia się od razu.

## Workspace i szczegóły pracy

- W stopce Sign in otwiera próbny przebieg logowania przez Clerk. Po wejściu na konto demonstracyjne stopka pokazuje jego nazwę i pozwala się wylogować. Ikony Settings i Model usage otwierają osobne widoki. Konto i jego stan są lokalne dla podglądu.

- Licznik w stopce otwiera zakładki OpenAI i Anthropic z paskami limitu 5-godzinnego i tygodniowego oraz terminami resetu. Wartości są przykładowe. Motyw ustawia się w Settings → Appearance.
- Menu rozmowy otwiera się prawym kliknięciem albo przez ⋮. Edit chat zmienia nazwę i obrazek w jednym modalu. Można wybrać awatar z biblioteki, wczytać własny plik lub przywrócić oryginalny obrazek. Zmiany są zapisywane lokalnie w przeglądarce. Menu zawiera też Mark done lub Move to Open oraz Remove z potwierdzeniem i Undo.

- Wiersz rozmowy ma dwutonową ikonę tematu z zestawu Phosphor, nazwę, czas ostatniej aktywności i jednoliniowy podgląd. Foldery workspace’ów są mniejsze. Przy zwiniętym workspace bursztynowa kropka sygnalizuje oczekującą decyzję.
- Pole Search chats filtruje listę. Po wpisaniu tekstu pojawia się ×, a Escape czyści aktywne pole. Osobny przycisk ⌘K otwiera paletę poleceń. Przycisk nowej rozmowy jest przy nazwie Moxxy. Przykładowe czasy używają strefy Europe/Warsaw.

- Każdy workspace ma grupę Open i zwijaną grupę Done z licznikiem. Użytkownik oznacza rozmowę przez Mark done i może ją przywrócić przez Move to Open lub Undo. Rozmowa pozostaje otwarta w głównym panelu podczas przenoszenia.
- Gdy agent potrzebuje decyzji, rozmowa jest na górze Open. Po odpowiedzi jej położenie ponownie wynika ze statusu ustawionego przez użytkownika. Filtr szuka w obu grupach i rozwija trafienia na czas wyszukiwania. Skrót ⌘K nadal otwiera paletę.
- Zwinięte Steps mają jeden wiersz. Podczas pracy agent aktualizuje jeden dymek postępu. Po pojawieniu się odpowiedzi historia komunikatów jest dostępna po rozwinięciu Steps. Gdy przebieg zostanie przerwany, ostatni komunikat zostaje w rozmowie.
- Rozwinięte Steps zawierają nazwy narzędzi, czasy, kopiowalne wejście i wyjście oraz Changed files. Każda zmiana ma nazwę pliku, liczbę dodanych i usuniętych linii oraz stary i nowy numer linii. Open in Diff otwiera ten sam plik w prawym panelu.
- „+” przy polu pisania otwiera załączniki, akcje, rozmowę głosową oraz ustawienia agenta. W podmenu Mode można wybrać Default, Plan, Research lub Goal. Po wyborze widać oznaczenie nad polem pisania i można z niego wrócić do ustawień domyślnych.
- Auto-approve ma osobny bursztynowy przełącznik i oznaczenie dla danej rozmowy. Set a goal przygotowuje pole na opis celu. Dopiero Start goal aktywuje Goal mode. Stan oznaczeń zostaje przy danej rozmowie podczas nawigowania po makiecie.
- Okrągły przycisk wysyłania z papierowym samolotem korzysta z akcentu Moxxy. Puste pole wyłącza wysyłanie. Gdy agent pracuje, composer pokazuje Stop i pozwala dodać wpisaną wiadomość do kolejki.
- Kolejka nad polem pisania pokazuje liczbę wiadomości i przewija się wewnątrz listy po przekroczeniu dostępnej wysokości. Długi tekst zawija się w swojej kolumnie, a akcje kolejki są wyrównane po prawej.
- Ołówek przy wpisie kolejki otwiera modal z pełną treścią. Zapis zachowuje pozycję wiadomości. Jeśli wiadomość opuści kolejkę podczas edycji, modal wyświetla ten stan i nadal pokazuje wpisany tekst.

## Zakres podglądu

Przykłady działają w jednym pliku HTML i korzystają z lokalnego stanu demonstracyjnego. Głos, Vault, uruchomienia agenta, terminal, przeglądarka, sterowanie komputerem i powiadomienia systemowe pokazują interfejs przykładowego przebiegu. Focus działa w obrębie strony podglądu. Konfiguracje dostawców, zewnętrzne połączenia i natywne okno Mini Chat pozostają poza zakresem makiety głównego czatu.
