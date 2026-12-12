# Decyzje

## 2026-12-11 · Wspólna belka mieści wejście do palety

- Decided by: Codex, propozycja do oceny.
- Why: Stała pozycja pozwala nauczyć się skrótu podczas pracy w czacie i ustawieniach.
- Rejected: Przycisk palety obok filtra sesji mieszałby dwa zakresy wyszukiwania.
- Rests on: [Zakres palety i filtra sesji](../../../desktop-design.md#L61).

## 2026-12-11 · Panel pracy otwiera się w kontekście rozmowy

- Decided by: Codex, propozycja do oceny.
- Why: Wynik i odwołanie do pliku są w wątku. Podgląd pliku zachowuje obok treść odpowiedzi agenta.
- Rejected: Stale otwarty panel zajmowałby miejsce w każdej sesji, również podczas czytania zwykłych odpowiedzi.
- Rests on: [Układ desktopowy](../../../desktop-design.md#L24) i przebadany w OpenBocie wzorzec przywoływania panelu przy aktywnej rozmowie.

## 2026-12-11 · Ustawienia otwierają się na Preferences

- Decided by: Codex, propozycja do oceny.
- Why: Motyw i powiadomienia zajmują wspólną, łatwą do przejrzenia stronę. Providers pozostaje osobną sekcją, osiągalną wprost przez hasło „model”.
- Rejected: Providers jako widok początkowy nadaje wysoki priorytet konfiguracji połączeń po pierwszym uruchomieniu.
- Rests on: [Bieżący domyślny widok i indeks ustawień](../../../desktop-design.md#L76).

## Automations w podglądzie Moxxy

- Automations jest osiągalne z lewego panelu i przez ⌘K. Automations otwiera planszę Workflows. W Schedules domyślny jest tydzień, bo w tej skali widać rytm pracy i najbliższe terminy. Miesiąc służy do przeglądu dalszych dat.
- Kliknięcie nagłówka przyszłego dnia otwiera formularz z wpisaną datą. Kalendarz zajmuje całą szerokość, a dni tygodnia mają więcej miejsca na wpisy. Pod nim Coming up grupuje najbliższe terminy według dat, a wybranie zadania otwiera szczegóły w tym samym obszarze.
- Historia pokazuje status i czas uruchomienia. Open in chat prowadzi do rozwiniętego wyniku w czacie. Pauza usuwa przyszłe terminy z kalendarza i zachowuje historię. Workflow i webhook mają własne widoki z odpowiednim wyzwalaczem.
- Ruch podpowiada kierunek zmiany okresu i pokazuje wejście szczegółów lub formularza. Zmiany klawiaturą i ustawienie ograniczenia ruchu mają natychmiastową zmianę widoku.
- Przykładowy kalendarz startuje 11 grudnia 2026 w strefie Europe/Warsaw. Zapis i uruchomienia demonstracyjne są lokalne dla przeglądarki.

### Plansza Workflows

- Katalog kroków i operacje na grafie pochodzą z `packages/workflows-builder`. New workflow otwiera pustą planszę z nazwą, opisem i docelową rozmową. Add step oraz puszczenie kabla na pustej planszy otwierają katalog ośmiu kroków. Zgoda operatora jest opcją Prompt i Skill.
- Condition ma złącza Then i Else. Switch ma nazwane przypadki i Default konfigurowane w inspektorze. Loop ma uporządkowane kroki wewnętrzne, warunek zakończenia, limit iteracji i jedno wyjście. Karty można rozmieścić ręcznie, a linie podążają za nimi. Kliknięcie linii otwiera opcję jej usunięcia. Prawy przycisk na karcie otwiera edycję i usunięcie.
- Pasek planszy pokazuje docelowy czat, pauzę i wznowienie. Selektor czatu otwiera się przy przycisku na planszy i grupuje wyniki wyszukiwania według workspace’u. Zmiana czatu dotyczy kolejnych uruchomień. Historia zachowuje czat przypisany w chwili uruchomienia.
- Przykład Release handoff · logic example pokazuje obie gałęzie i zachowuje dostęp do wcześniej zapisanych workflow. Test run odtwarza lokalną symulację, w której można ustawić wynik bramki. History prowadzi do wyniku w czacie makiety.

### Webhooks

- Wybrany webhook pokazuje na planszy zdarzenie wejściowe, instrukcję dla Moxxy i czat docelowy. Historia dostarczeń znajduje się pod trasą. Preview delivery zapisuje wynik w makiecie i daje przejście do czatu.

## Tworzenie w sidebarze podglądu

Stały plus w nagłówku otwiera menu New chat i New workspace. Etykiety są widoczne razem, a pozycja przycisku i szerokość nagłówka pozostają stałe. Formularz czatu podpowiada workspace aktywnej rozmowy albo właśnie utworzony workspace. Nowe workspace’y i wpisy czatów zapisują się w przeglądarce podglądu.

Akcja przy nagłówku workspace’u otwiera edycję nazwy i koloru. Wspólny symbol folderu odróżnia workspace’y od rozmów, a kolor pomaga rozpoznać folder na liście. Na desktopie plansza Workflows wypełnia miejsce pod zakładkami i kończy się na dolnej krawędzi sidebara. Na wąskim ekranie plansza przewija się w pionie razem z widokiem.

## Kontrast głównych przycisków podglądu

Przyciski z pełnym pomarańczowym tłem korzystają ze wspólnego stylu `primary-action`, który ustawia biały tekst i kolor po najechaniu dla obu motywów. Test `primary-action.test.cjs` sprawdza widoczne akcje w przeglądarce przed i po najechaniu.

## Fokus i menu wiersza czatu

Najechanie i kliknięcie przycisku mogą zmienić jego wypełnienie. Fokus klawiatury jest oznaczony linią 1 px wewnątrz kontrolki. Obudowy pól wyszukiwania i edycji pokazują pojedynczą linię również wtedy, gdy pole ma fokus do pisania. Przycisk menu jest wyśrodkowany względem całej wysokości wiersza czatu na desktopie i ekranach dotykowych. Test `focus-states.test.cjs` sprawdza te zachowania w przeglądarce.

## Wybór modelu przy polu wiadomości

Kliknięcie nazwy modelu otwiera listę przy polu wiadomości i ustawia fokus w wyszukiwarce. Wyniki są pogrupowane według providera i domyślnie obejmują cały katalog makiety. Filtr w nagłówku zawęża listę z zachowaniem wpisanej frazy. Wybór modelu od razu aktualizuje bieżący czat. Suwak Effort i wykorzystanie kontekstu są w rozwijanych sekcjach pod listą.


## Przegląd Stageshow v50

- W selektorze modeli pole wyszukiwania, filtr i zamknięcie mają stałe położenie. Wyniki i ustawienia przewijają się pod nimi.
- Miesiąc pokazuje na szerokim kalendarzu pełne nazwy zadań, z godziną w kolejnym wierszu. W węższym kalendarzu przycisk z liczbą zadań otwiera agendę dnia z pełnymi nazwami i godzinami.
- W Workflows dotyk pozwala przenosić karty i łączyć porty. Inspektor edycji kroku ma własną kolumnę na szerokiej planszy i własny widok na węższej. Zamknięcie wraca do edytowanej karty i poprzedniego ujęcia planszy.

## Plan & subagents w v51

W wąskiej kolumnie czatu etykieta **Review team** i znacznik rozwijania mieszczą się w pierwszym wierszu, a pełne podsumowanie statusów w drugim. Podsumowanie pozostaje widoczne po zwinięciu grupy. Test przeglądarkowy sprawdza etykietę i statusy przy 1440, 1024, 390 i 320 px.

## Wykonanie przepływu w v52

- **History** przy górnej krawędzi planszy otwiera listę prób. Wybrane uruchomienie przywraca zapisaną wersję grafu z danymi wejściowymi, wynikiem i stanem każdego kroku. Porównanie z wcześniejszą próbą zaznacza zmienione wyniki na planszy i pokazuje poprzednią wartość w inspektorze.
- **Test this step** używa danych próbnych lub wyników ostatniego wykonania. Wynik trafia do osobnego wpisu historii. **Insert data** wstawia odwołanie do wyzwalacza lub wyjścia poprzedniego kroku. Inspektor pokazuje instrukcję po podstawieniu przykładowych danych.
- Pasek planszy pokazuje typ wyzwalacza i cel dostarczenia. Karta Approval przyjmuje akceptację albo odrzucenie. Po odrzuceniu plansza wyjaśnia, dlaczego dostarczenie zostało zablokowane.
- **Edit with AI** pokazuje podgląd zmiany, pozwala go odrzucić, zastosować lub cofnąć ostatnią zastosowaną zmianę. Makieta lokalnie obsługuje przykładowe prośby o zmianę nazwy, instrukcji lub dodanie zgody. Wykonanie kroków i dostarczanie wyniku są symulowane.

## Inspektor przy grafie w v53

- Edytor, historia, konfiguracja wyzwalacza i dostarczania oraz edycja z AI mieszczą się obok grafu przy 1440 i 1024 px. Przy 390 i 320 px graf dopasowuje się nad inspektorem. Przewijanie formularza utrzymuje jego nagłówek, planszę i akcje kroku na ekranie. Po zamknięciu wraca widok planszy i fokus sprzed otwarcia.
- Nagłówek edytora pokazuje nazwę i ikonę kroku. Nazwa i treść polecenia są na pierwszym planie, identyfikator kroku w **Execution options**. Checkboxy zachowują natywną obsługę i mają pełne wiersze z widocznym zaznaczeniem i fokusem. **Test this step** i **Save step** są w stałej stopce inspektora.

## Prostsza edycja kroków w v54

- **Run after** podsumowuje zależności i pozwala je zmienić w tej samej sekcji. Graf pokazuje nazwy kroków, a klucze potrzebne do odwołań są dostępne w **Data and references** razem z formatem wyniku i parametrami JSON.
- W **How this step runs** regułę widać po wybraniu uruchamiania warunkowego, a liczbę ponowień po wybraniu **Try again**. Podpowiedź w formularzu pokazuje przykład zapisu reguły.
- Opcje wyzwalacza, dostarczania i kroków używają tego samego wiersza wyboru co lista rozmów. Na szerokiej planszy inspektor i graf mają wspólne górne i dolne krawędzie. Rozwijanie ustawień przewija zawartość inspektora.

## Gotowe opcje w edytorze v55

- **Workflow to run** zawiera zapisane przepływy. Własną nazwę można jeszcze podać przez **Enter a workflow name**.
- **Step key** pozwala zachować obecny klucz, wygenerować unikalny klucz z nazwy kroku albo podać własny. Zapis aktualizuje istniejące połączenia i odwołania do wyniku kroku.
- **How this step runs** i **Data and references** są rozwinięte po otwarciu edytora. **Try again** odsłania listę liczby ponowień.

## Edycja na planszy w v56

- **Trigger** otwiera ustawienia tuż pod swoją kartą. Tryb uruchomienia ma listę z ikonami, a harmonogram i zdarzenie pojawiają się po wybraniu odpowiedniego trybu.
- **Edit prompt** otwiera pole edycji przy wybranym kroku. **Insert data** otwiera listę odwołań przy polu. Zapis i anulowanie przywracają fokus na karcie.
- **Add step** otwiera przy planszy listę z wyszukiwaniem i grupami. W wąskim oknie przewija się lista wyników, a graf zachowuje położenie po otwarciu edytora i menu.

## Wyjście i zatwierdzenie w v57

- **Delivery** otwiera edytor przy karcie. Menu pozwala wybrać przypisany czat, powiadomienie albo zapis wyniku w historii. Wybór czatu korzysta ze wspólnej listy rozmów z wyszukiwaniem. Wynik ostatniej próby, w tym powód zablokowania dostawy, jest widoczny w tym samym edytorze.
- **Edit question** otwiera pole z pytaniem bezpośrednio na karcie zatwierdzenia. Po zapisie karta pokazuje nowe pytanie. Podczas próby miejsce edycji zajmują akcje zatwierdzenia i odrzucenia. Escape anuluje zmiany i przywraca fokus.
- Edytory i menu zachowują położenie grafu przy 1440, 1024, 390 i 320 px. Przy wąskim oknie lista czatów otwiera się w górę, jeśli jest tam dość miejsca.

## Edycja po kliknięciu karty w v58

- Kliknięcie karty **Prompt** lub **Approval** otwiera pole polecenia lub pytania przy karcie. Fokus od razu trafia do treści. Nowo dodane karty tych typów otwierają ten sam edytor.
- Menu pod trzema kropkami zawiera **Step settings** i skróty do zmiany nazwy, zależności oraz próby kroku. W ustawieniach zatwierdzenia nagłówek i etykieta pola opisują pytanie. Po zapisie ustawień, także po zmianie klucza kroku, fokus wraca do menu karty.
- Krótka edycja i menu zachowują położenie grafu przy 1440, 1024, 390 i 320 px. Pełne ustawienia są obok grafu na szerokim ekranie i pod nim na wąskim.

## Warunek i sub-workflow w v59

- Kliknięcie karty **Condition** otwiera treść sprawdzenia oraz menu **If yes** i **Otherwise**. Każda ścieżka może prowadzić do kilku kroków. Menu pomija kroki, które utworzyłyby cykl. Wybór ścieżki do testu jest w **Step settings**.
- Karta **Sub-workflow** otwiera wybór zapisanego przepływu z opcją wpisania własnej nazwy. Własne dane wejściowe są w **Step settings**. Oba krótkie edytory otwierają się także przy dodaniu karty.
- Krótka edycja i menu zachowują położenie grafu przy 1440, 1024, 390 i 320 px. Pełne ustawienia są dostępne z menu pod trzema kropkami.

## Wynik kroku na planszy w v60

- **Run** obok trzech kropek uruchamia próbę zapisanego kroku. Jeśli potrzebuje danych z wcześniejszych kroków, korzysta z ostatnich zapisanych wyników albo z danych przykładowych.
- **Result** otwiera się pod kartą. Przy dolnej krawędzi okna plansza przewija się o miejsce potrzebne do odczytania wyniku. Zamknięcie przywraca fokus na **Run**.
- Wynik jest widoczny także w **History** jako osobna próba kroku. Próba kroku nie uruchamia dostarczania wyniku przepływu.

## Wspólne pola automatyzacji w v61

- Krótka edycja na karcie, pełne ustawienia, harmonogramy i webhooki używają tych samych pól i menu. Wybraną opcję oznacza znacznik. Wyszukiwarki czatów i kroków mają przycisk czyszczenia, który przywraca fokus w polu.
- **Ask for approval** korzysta z przełącznika znanego z ustawień modelu. Limit powtórzeń można wpisać albo zmienić przyciskami „−” i „+”.
- Godzinę można wybrać z dwóch kolumn lub wpisać z dokładnością do minuty. Harmonogram ma również kalendarz z obsługą strzałek. Błąd pojawia się przy polu i znika po rozpoczęciu poprawiania wartości.
- **Enter** zatwierdza wybór w menu. **Tab** przechodzi do następnego pola. **Escape** zamyka najpierw otwartą listę i przywraca fokus na jej przycisk.

## Karty i historia kroku w v62

- Nagłówek karty pokazuje rodzaj kroku i ostatni status. Pod nim są nazwa, dwie linie opisu i wspólny wiersz z historią, **Run** oraz menu.
- Licznik przy ikonie historii otwiera **Step history**. Każdy wpis pokazuje wynik lub przyczynę jego braku. **Inputs** rozwija zapisane dane i polecenie. Przy warunku widać też dokąd prowadziła wybrana ścieżka. **View on board** przywraca graf z chwili uruchomienia.
- Test pojedynczego kroku trafia tylko do jego historii. Zmiana nazwy lub klucza zachowuje powiązanie ze starszymi wynikami. Historia w makiecie jest lokalna.
- Wynik **Run** otwiera się pod kartą. Kolejne kroki ustępują mu miejsca i zachowują połączenia. Zamknięcie przywraca układ. Zmiana rozmiaru okna z otwartym wynikiem przenosi go razem z kartą.

## Wyniki całego przepływu w v63

- Po **Test run** każdy zakończony krok od razu pokazuje wynik pod swoją kartą. Przed zatwierdzeniem można przeczytać wyniki wcześniejszych kroków. Przy pominięciu, odmowie lub zatrzymaniu widać przyczynę braku wyniku.
- Nagłówek wyniku zwija i rozwija pojedynczy blok. **Collapse results** oraz **Expand results** obejmują cały przepływ, także kroki, które dopiero się zakończą.
- Układ uwzględnia rzeczywistą wysokość tekstu i zachowuje wyrównanie kart. Na wąskim ekranie połączenia wychodzą spod wyników. Pozycje zapisane przez użytkownika pozostają niezależne od rozwinięcia wyników.
- Po odświeżeniu wraca ostatni przebieg z zapamiętanym stanem zwinięcia. Podczas osobnej próby **Run** tylko wybrana karta pokazuje wynik testowy. Zamknięcie próby przywraca poprzedni widok. Po zmianie grafu wcześniejsze wyniki pozostają w historii.
