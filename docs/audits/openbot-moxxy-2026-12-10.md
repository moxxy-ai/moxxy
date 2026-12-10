# OpenBot i Moxxy — porównanie architektury, użycia i priorytetów produktowych

**10 grudnia 2026 r.** Analiza dla zespołu Moxxy. OpenBot 0.88.0 z katalogu wskazanego przez użytkownika, commit `8d840bf6c`. Moxxy Desktop 0.52.0, commit `94dd7766f` na gałęzi `feat/feature-sdk-ai-vercel-provider`, wraz z lokalnymi zmianami dotyczącymi dostawcy modeli. OpenBot to produkt Synthetify Labs, repozytorium `nightly-labs/openbot` i aplikacja `run.openbot.mobile`. Nazwa folderu z klonem nie oznacza, że badamy statystyki produktu Grok. [Źródła OpenBota][ob] · [Moxxy w badanej rewizji][mx] · [Migawka liczników i danych wydawniczych](openbot-moxxy-2026-12-10-dane.json)

## Decyzja dla Moxxy

**Moxxy ma pomagać każdemu, kto chce wykonać zadanie na komputerze lub telefonie.** Dlatego na początek proponuję trzy czynności wspólne dla wielu zawodów: „Napisz odpowiedź”, „Porównaj dwa pliki” i „Ułóż plan z moich notatek”. Każdy może też od razu wpisać własne polecenie. Przykłady programistyczne przydają się w rozmowie o kodzie. Wybór zawodu przy pierwszym uruchomieniu dokładałby krok osobie, która już wie, czego potrzebuje. To korekta rekomendacji z 11 grudnia. Dane w raporcie pochodzą z 10 grudnia. [Odbiorcy według kontraktu Moxxy](../../PRODUCT.md) · [Katalog umiejętności][skills] · [Obecny ekran nowej rozmowy Moxxy][empty]

Drugim pomysłem do sprawdzenia jest odpowiedź z telefonu na pytanie w sprawie rozpoczętej przy komputerze. Telegram i Discord dają tanią drogę do pierwszej próby wśród osób, które już ich używają. Dla pozostałych kandydatem jest widok mobilny otwierany w przeglądarce. O wyborze kanału dla szerszej grupy powinny zdecydować próby z jej uczestnikami. [Przykład mobilnej decyzji][approval] · [Kanały Moxxy][mf]

### Co wiemy o rzeczywistym użyciu

| Obserwacja | Liczba i okres | Co z niej wynika |
|---|---:|---|
| Android, OpenBot Mobile | **50 tys.+ pobrań**, 660 opinii wyświetlanych na karcie US/en, odczyt 10 XII | Klient ma dystrybucję poza grupą testową. Sklep nie podaje tutaj aktywnych osób ani liczby zatwierdzeń. [Google Play][play] |
| iOS, OpenBot Mobile | **186 ocen, 4,9/5** na karcie USA, odczyt 10 XII | To oceny użytkowników jednego sklepu krajowego. Odrębny odczyt Apple Lookup w migawce zwrócił 183 oceny. W całym raporcie dla tej miary używam widocznej karty sklepu. [App Store USA][apple] |
| Osobiste relacje o pracy zdalnej | Co najmniej **4 różnych autorów wśród 50 najnowszych recenzji tekstowych USA**, daty wpisów 27 X–8 XII. Również **1 przykład w 17** wpisach z Polski | Opisują m.in. zlecanie pracy komputerowi pozostawionemu w domu i sprawdzanie wyniku z dala od Maca. Polski autor opisuje iPhone i Windows połączone z tym samym serwerem. Dobrowolne recenzje potwierdzają istnienie zastosowania. Nie są reprezentatywną próbą do estymacji odsetka klientów. [Apple USA][reviewsus] · [Apple Polska][reviewspl] |
| Zgody w działającej aplikacji | **2 zgody w poprzedniej godzinie** według zgłoszenia iOS z 1 XII. Oddzielne zgłoszenia z 9 i 10 XII dokumentują nieaktualne przyciski na iOS i problem z treścią zgody workflow na Androidzie | To przykłady faktycznej interakcji. Pokazują, że odbiorca potrzebuje również kontekstu i historii rozstrzygnięcia. Konta publikujące zgłoszenia nie dają wiarygodnej deduplikacji osób. [Historia][approval] · [Nieaktualne przyciski][stale] · [Android][androidissue] · [Wiele wątków][threadsissue] |
| Produkcyjna infrastruktura zdalna | **69 906** otwartych połączeń sygnalizacyjnych i **18 906** połączeń peer na **7 węzłach** 7 XII o 12:32 UTC. Średnio **62 859** alokacji TURN między 11:30 a 12:10 UTC | Pomiar utrzymującego usługę zespołu potwierdza realny ruch i koszt stałej gotowości. Komputer lub telefon może utrzymywać kilka połączeń. Nie przeliczam ich na ludzi, sesje czatu ani przychód. [Tabela operatora][capacity] |
| Udział mobile w sygnalizacji | Według opisu poprawki z 28 XI klient mobilny wysyłał **53% z ok. 1 120 żądań biletu sesji na minutę** | Jedna para telefon–niedostępny serwer mogła powodować ok. **57 prób/h**. W projekcie Moxxy powodzenie świadomej akcji będzie lepszą miarą niż liczba połączeń. [Pomiar i przyczyna ponowień][ticket] |
| Rozszerzenie Chrome | **40 tys. użytkowników** według zaokrąglonego licznika Chrome Web Store, 33 oceny, odczyt 10 XII | Są odbiorcy całego rozszerzenia. Nie wiadomo, ilu używa udostępniania karty, panelu czatu lub innej konkretnej funkcji. [Chrome Web Store][chrome] |

### Które zadania ludzie wybierają

Publiczne API pokazuje pole `installs` przy poszczególnych pozycjach. Sprawdziłem również zapis po stronie serwera. Nowe potwierdzenie instalacji podnosi licznik, a ponowienie z tym samym identyfikatorem nie powinno go podnieść ponownie. Jedna osoba może instalować różne pozycje i wracać do tej samej. Umiejętności bywają instalowane razem z profilem agenta. Są to więc **liczniki instalacji**, bez publicznego mianownika osób, które widziały pozycję, i bez informacji o wykonaniu zadania po instalacji. [Ranking agentów][agents] · [Ranking umiejętności][skills] · [Implementacja licznika agentów][receipts] · [Implementacja licznika umiejętności][skillreceipts]

| Profil agenta | Instalacje | Umiejętność | Instalacje |
|---|---:|---|---:|
| Dr. Eggbot, tworzenie agentów i rutyn | 17 149 | Working With Teammate Agents | 39 467 |
| Research Desk, badanie tematu ze źródłami | **10 490** | Routine Healthcheck | 26 008 |
| Chief of Staff, poranny przegląd spraw | 7 506 | Project Plan | 25 621 |
| Change Reviewer, przegląd zmian | **7 163** | Change Review | 21 905 |
| Bug Fixer, diagnoza i weryfikacja poprawki | **5 586** | Bug Triage | 16 662 |
| QA Tester, weryfikacja wydania | 3 931 | Daily Brief | 12 418 |
| Copy Editor, redakcja tekstu | 2 016 | Meeting Actions | 15 218 |

W migawce z 10 grudnia umiejętność **Meeting Actions** miała **15 218 instalacji**, a **Daily Brief** miała **12 418**. Obie dotyczą pracy, która zdarza się w wielu zawodach. Katalog liczy instalacje, w tym instalacje w pakiecie. Nie podaje zawodu osoby ani liczby ukończonych zadań. Przeglądy kodu i naprawianie błędów mają osobny sygnał w danych i zasługują na własne przykłady dla osób pracujących z kodem. Dla tej grupy mamy też dane Codex o wykonaniu co najmniej jednej umiejętności w tygodniu kończącym się 11 VI 2026 r. Dotyczyło to **25,7% tygodniowo aktywnych indywidualnych** i **30,4% organizacyjnych** użytkowników tego produktu. [Ranking umiejętności][skills] · [Agent do redakcji tekstu][agents] · [Badanie Codex][codexskills]

### Jak duża jest różnica w dystrybucji

Obie kolumny policzyłem identycznym filtrem GitHub Releases. Wybrałem publiczne wydania stabilne opublikowane **9 XI–8 XII 2026 włącznie, według UTC**. Dla ich plików `.dmg`, `.exe`, `.AppImage` i `.deb` zsumowałem **wartość licznika od publikacji pliku do chwili odczytu 10 XII**. Nie jest to liczba pobrań wykonanych w ciągu tych 30 dni. Archiwa ZIP, manifesty i pakiety aktualizacji JS są poza filtrem. [API wydań OpenBota][releaseso] · [API wydań Moxxy][releasesm] · [Wszystkie uwzględnione pliki i ich liczniki](openbot-moxxy-2026-12-10-dane.json)

| Wskaźnik | OpenBot | Moxxy |
|---|---:|---:|
| Wydania z plikami spełniającymi kryterium | 28 | 13 |
| Uwzględnione pliki | 140 | 52 |
| Pobrania DMG | 79 778 | 53 |
| Pobrania EXE | 394 597 | 82 |
| Pobrania AppImage | 402 784 | 101 |
| Pobrania DEB | 0 | 17 |
| **Suma liczników plików** | **877 159** | **253** |
| Gwiazdki / forki repozytorium, odczyt 10 XII | 16 058 / 1 565 | 6 / 1 |

OpenBot dystrybuuje badane pliki na dużo większą skalę. Moxxy potrafi aktualizować warstwę aplikacji małym pakietem JS, a projekty mają inne częstotliwości wydań, ścieżki instalacji i aktualizatory. Pobrania obejmują powtórki oraz automaty. **Nie ma podstaw do dzielenia tych liczb i ogłaszania stosunku liczby użytkowników.** Osobno npm odnotował **3 414 pobrań `@moxxy/cli` wykonanych od 9 XI do 8 XII**. To rzeczywiste pobrania pakietu w tym oknie, z możliwością udziału CI i wielokrotnych instalacji. [npm][npm] · [Aktualizacje desktopu Moxxy][mupdate]

## OpenBot od środka

### Desktop, agent i zapis rozmowy

| Warstwa | Technologia w badanej wersji | Za co odpowiada |
|---|---|---|
| Powłoka desktopowa | **Electron 45.3.4**, electron-vite 6, electron-builder 26 | Okna, proces główny, dostęp do systemu, pakowanie na macOS, Windows i Linux. |
| Interfejs | **SolidJS 2.0.3**, TypeScript 7.0.2, Vite 8.3.5 | Widoki agenta, chat, kolejki, pliki, terminal i wspólne elementy klienta webowego. React pojawia się w aplikacji mobilnej. |
| Środowisko monorepo | **Bun 1.4.2**, wymaganie Node.js **24+**, Biome, Vitest, Storybook i GitHub Actions | Bun zarządza pakietami i skryptami. Proces główny desktopu działa w środowisku Electrona. Serwis sygnalizacji uruchamia Bun. |
| Silnik | TypeScript, `AgentService`, adaptery dostawców, ACP i MCP | Każdy trwały agent ma instrukcje, workspace, powiązanie z sesją dostawcy i kolejkę. Można delegować pracę i wracać do niej po ponownym uruchomieniu. |
| Dane | Lokalny **SQLite**, `openbot.db`, implementacja korzystająca z `node:sqlite`, pliki na dysku | Host zapisuje agentów, rozmowy, kolejki, reakcje, rekordy załączników i powiązania z dostawcami. Lokalny model danych umożliwia wyszukiwanie i raportowanie. |
| Dostawcy i narzędzia | M.in. Codex App Server, Claude Agent SDK, Grok, OpenCode, Gemini, Cursor, niestandardowi agenci ACP i połączenia kompatybilne z OpenAI | Użytkownik może utrzymywać zespół trwałych agentów korzystających z różnych połączeń. Jest też sterowanie przeglądarką, terminal przez PTY/xterm i opcjonalne sterowanie aplikacjami przez `cua-driver`. |

[Manifest i wersje][opkg] · [Mapa repozytorium i własność danych][structure] · [Implementacja usługi agentów][service] · [Integracje z dostawcami][providers] · [Computer Use][computer]

**Przebieg pojedynczej wiadomości.** Użytkownik pisze do konkretnego agenta w interfejsie Solid. Typowany most `preload` przekazuje polecenie do procesu głównego. Usługa agenta kieruje je do właściwej kolejki i sesji dostawcy. Zdarzenia dostawcy aktualizują lokalny stan utrwalony w SQLite. Desktop otrzymuje aktualizację przez IPC, a podłączony klient zdalny przez protokół hosta. Dzięki temu telefon i komputer mogą widzieć tego samego agenta i to samo oczekujące pytanie. Przykładowo w rozmowie kanałowej można wskazać właściciela zadania, zatrzymać je, wznowić lub przypisać ponownie. [Struktura i granice procesów][structure] · [Zachowanie kanałów zespołowych][channels]

### Dostęp zdalny, aplikacja webowa i hosting

1. **Konto i uprawnienia.** Użytkownik loguje się m.in. kodem wysłanym e-mailem. Usługa kont na Cloudflare Workers sprawdza członkostwo i wydaje krótko ważny podpisany bilet dla wybranego hosta i roli. W tej warstwie występują D1 i Durable Objects.
2. **Uzgodnienie połączenia.** Klient i host nawiązują połączenie WSS z usługą Signal. To własny serwis projektu w Bun/Elysia, odrębny od komunikatora o tej nazwie. Pomaga stronom uzgodnić WebRTC i wydaje tymczasowe dane TURN.
3. **Przesył danych roboczych.** Po zestawieniu połączenia Team API używa kanałów WebRTC do poleceń, zdarzeń i plików. ICE wybiera trasę bezpośrednią lub pośredniczącą przez coturn. Dla zwykłej sesji konto i sygnalizacja organizują połączenie, a treści rozmów i plików płyną kanałem host–klient. Integracje z komunikatorami, push i usługi generowania mediów mają własne ścieżki danych.
4. **Różne miejsca wykonania.** Host może działać na komputerze użytkownika, na własnym serwerze lub jako płatna instancja. W wariancie zarządzanym OpenBot uruchamia linuksowy sandbox w boat; obsługuje sen i budzenie, również dla zadań zaplanowanych. W tym wariancie dane hosta znajdują się na wynajętej instancji. Repo opisuje także Docker, wdrożenia self-hosted, Umbrel i AWS ECS.
5. **Interfejs webowy.** Po zalogowaniu do `/app` użytkownik uzyskuje dostęp do hosta, historii, czatu, plików, pytań i części ustawień. Web współdzieli komponenty z desktopem i podmienia transport. Podgląd przeglądarki agenta i zdalne sterowanie całym pulpitem to oddzielne możliwości. Dokumentacja wskazuje ograniczenie pełnego viewer’a pulpitu w przeglądarkowym MVP.

[Protokół połączenia i wyjątki][remote] · [Klient webowy i ograniczenia][web] · [Infrastruktura kont][structauth] · [Serwery zarządzane][hosted] · [Własny serwer][selfhost]

### Mobile i dodatkowe urządzenia

iOS i Android mają wspólnego klienta **React Native 0.88.1, React 19.3, Expo 58 i Expo Router**. UI korzysta z **HeroUI Native, Uniwind, Tailwind CSS i Lucide**. Do połączenia z hostem projekt ma natywny transport `react-native-webrtc` i ścieżkę opartą na WebView. Zaszyfrowana kopia niedawnego stanu pozwala pokazać agentów i rozmowy przed odzyskaniem połączenia. Host pozostaje źródłem prawdy o tym, czy decyzja nadal czeka. [Manifest mobile][mobilepkg] · [Przełączanie transportu][transport] · [Pamięć podręczna workspace][cache] · [Style mobile][mstyle]

Integracje natywne obejmują APNs/FCM, Live Activities na iPhonie, powiadomienia i widżety, a także kod dla Apple Watch, Wear OS i CarPlay. Źródła dotyczące ruchu powiadomień mierzą dostawy lub próby aktualizacji. Nie pokazują, ilu ludzi przeczytało powiadomienie, używa zegarka lub zatwierdziło zadanie na ekranie blokady. Rozszerzenie Chrome w standardzie Manifest V3 daje jeszcze inną powierzchnię: panel działający w normalnej przeglądarce użytkownika. [Zachowanie telefonu i powiadomień][channels] · [Zegarek][watch] · [CarPlay][car] · [Rozszerzenie i struktura projektu][structure]

### Styl i biblioteki UI

OpenBot ma własny pakiet **`@openbot/ui`** dla SolidJS. Złożone elementy interaktywne opierają się na **Kobalte**, ikony na **Lucide**, a komponenty i scenariusze dostępności można oglądać w **Storybooku**. Wspólnymi tokenami CSS zarządza `@openbot/brand`; domyślną bazą jest motyw ciemny, a jasny nadpisuje wartości. Przykładowy niebieski akcent ciemnego motywu to `#007cf7`. Kontrolki używają skali 24, 28, 32 i 36 px. Stos fontów obejmuje systemowe kroje, Inter Variable i Segoe UI. Desktop i web współdzielą komponenty, zaś mobile adaptuje tokeny do natywnych kontrolek i własnej palety. [Kontrakt UI][ui] · [Tokeny][tokens] · [Style telefonu][mstyle]

W Moxxy warto zastosować sposób sprawdzania stanów kontrolek, np. jak wygląda zgoda aktywna, wygasła i rozstrzygnięta na innym urządzeniu. Migracja z Reacta na Solid lub zmiana charakterystycznego pomarańczu nie rozwiązuje żadnego z udokumentowanych problemów użytkowników. Moxxy ma własny system komponentów, tokeny, tryby jasny i ciemny oraz reguły dostępności ruchu. [Kontrakt wyglądu Moxxy][mdesign]

### Analityka, prywatność i utrzymanie

**OpenBot mierzy efekt pracy.** Jego główny wskaźnik to liczba kont w tygodniu, na których zakończono sukcesem co najmniej jedną turę zainicjowaną przez człowieka. Obserwuje również odsetek udanych tur, P90 czasu ich trwania, błędy akcji i powroty po jednym oraz czterech tygodniach. Produkcyjna analityka używa własnej instalacji **OpenPanel**. Osobne zdarzenia opisują desktop, proces hosta, web, mobile, rozszerzenie i backend. Zdefiniowano dozwolone pola i wykluczono m.in. treść promptów, wiadomości i plików. Dla desktopu i telefonu polityka domyślna zależy od kraju/strefy czasowej, a użytkownik ma ustawienie analityki. Statystyki kosztów i tokenów konkretnego agenta są odrębnym mechanizmem hosta. [Kontrakt metryk][analytics] · [Analityka lokalna i produktowa][analyticsarch] · [Regionalne ustawienie domyślne][region]

**Konkretny efekt diagnostyki.** W pomiarze siedmiodniowym wersji 0.81.1 na **173 komputerach z Windows** sprawdzanie wersji odpowiadało za **15,5% profilowanego czasu zajętości głównej pętli**. Zespół przeniósł operację poza ten proces. Pomiar wskazuje przyczynę, którą udało się usunąć. Nie jest miarą całkowitego CPU ani pomiarem przyspieszenia po wdrożeniu. [Commit opisujący profil i zmianę][profile]

**Moxxy ma inny kontrakt.** Zlicza lokalnie tokeny i użycie umiejętności, ma audyt działań oraz opcjonalny eksport OTLP. Nie znalazłem centralnej telemetrii pozwalającej wyliczyć retencję całej populacji Moxxy. Do pilotażu można rekrutować chętnych, liczyć przy urządzeniu i uzyskać od nich tygodniowe zestawienia. Instalacja OpenPanel nie jest warunkiem przeprowadzenia próby. Należy też odróżniać prywatność telemetrii od synchronizacji: w kompilacjach Moxxy z odpowiednią konfiguracją nowo zapisany obsługiwany klucz zalogowanego użytkownika może trafić do Clerk, zgodnie z ustawieniem konta. [Statystyki Moxxy][musage] · [Przepływ danych][mdata] · [Synchronizacja kluczy][maccount]

### Inne elementy istotne przy ocenie produktu

- **Automatyzacje i integracje.** Rutyny z harmonogramem i webhookami, workflow, komunikatory, współpraca agentów, rynek profili i umiejętności. Katalog pluginów ma odrębny mechanizm dystrybucji. Liczb instalacji agentów i umiejętności nie należy przypisywać całemu katalogowi MCP. [Agenci i automatyzacje][oagents] · [Dystrybucja pluginów][plugins]
- **Konto i funkcje biznesowe.** Członkostwo w hostach, role, zaproszenia, billing, kredyty i udostępnianie opublikowanych stron. R2 przechowuje m.in. zasoby publikowanych stron i mobilne aktualizacje OTA. Są również moduły poczty, CRM i portfela. Wartość tych modułów dla klientów Moxxy wymaga osobnego dowodu. [Mapa usług][structure] · [Zakres hosta i billing][servers]
- **Licencja i wydania.** Główny projekt OpenBot deklaruje **PolyForm Noncommercial 1.0.0**, Moxxy **MIT**. Projektując komercyjną funkcję, można opisać scenariusz użytkownika i napisać własną implementację. Przejęcie kodu wymaga odrębnej oceny praw do wykorzystania. Desktop OpenBota jest dystrybuowany przez GitHub Releases, a wydanie mobilne korzysta także z EAS i podpisywanych aktualizacji OTA. [Licencja OpenBota][lic] · [Tekst PolyForm][poly] · [Licencja Moxxy][mlic] · [Proces mobile][mobiledoc]

## Oba stosy obok siebie

| Warstwa | OpenBot | Moxxy |
|---|---|---|
| Desktop | Electron 45.3.4, SolidJS 2.0.3, Vite 8 | Electron 43.8.3, React 18.3.1, Vite 6.4.5 |
| Runtime i komunikacja | Trwali agenci, kolejki i sesje dostawców na hoście. Electron IPC lokalnie, Team API przez WebRTC zdalnie. | Osobny runner przestrzeni roboczej. Typowany Electron IPC, potem dwukierunkowy JSON-RPC przez gniazdo Unix lub named pipe Windows. Kanały dostarczają do sesji wiadomości i pytania o zgodę. |
| Stan i kontekst | SQLite na hoście, projekcje rozmów i zdarzeń, pliki obok bazy. | Dziennik rozmów JSONL, agregaty JSON, pamięć w Markdown, wyszukiwanie tekstowe/wektorowe, kompakcja i odtwarzanie historii. |
| AI | Zespół nazwanych agentów, kilka CLI i dostawców, utrzymanie tożsamości i kolejek. | Własna pętla przy połączeniu API albo powierzenie pracy Claude Code, Codex lub OpenCode. W analizowanej gałęzi także Vercel AI Gateway. |
| Telefon i web | Klient React Native + Expo, pełniejszy web współdzielący UI i rozszerzenie Chrome. | Komunikatory i przeglądarkowy kanał WebSocket do widoków z czatem. Opcjonalny tunel proxy udostępnia lokalny widok na zewnątrz. Zwykła ścieżka TLS tego podglądu kończy się na relayu. |
| Narzędzia systemowe | Osadzona przeglądarka, sterowanie komputerem przez proces cua-driver, narzędzia terminalowe. | Chromium w desktopie lub Playwright poza nim. Własne programy Computer Use w Swift na macOS i C++ na Windows i Linuksie. |
| Projekt interfejsu | Własne UI z Kobalte i Lucide, wspólne tokeny, Storybook; mobilne HeroUI Native. | Własne komponenty React i ikony SVG, design tokens, CSS i pomarańcz marki. Terminalowy UI oparty na Ink. |
| Budowanie i dystrybucja | Bun workspaces, electron-builder, wydania GitHub, Docker, mobilne sklepy i OTA. | pnpm 10.30, Turborepo, Vitest, GitHub Actions, podpisane pakiety aktualizacji desktopu i osobne aktualizacje natywnej powłoki. |

[Manifest OpenBota][opkg] · [Aktywna architektura Moxxy][march] · [Manifest desktopu Moxxy][mdesk] · [Wersje Moxxy][mlock] · [Połączenia z agentami][mconn] · [Tunel Moxxy][mtunnel] · [Przeglądarka Moxxy][mbrowser] · [Natywne sterowanie Moxxy][mcomputer]

## Gdzie Moxxy ma przewagę, a gdzie ustępuje

„Lepiej” oceniam względem konkretnej pracy użytkownika. Nie porównywałem szybkości wykonania identycznych zadań na tym samym modelu, zużycia RAM, częstości awarii ani kosztu infrastruktury obu produktów. Do tych ocen potrzebny byłby wspólny benchmark lub porównywalne dane produkcyjne.

| Zadanie użytkownika | Ocena | Podstawa |
|---|---|---|
| Wrócić do tego samego agenta z drugiego urządzenia | **Przewaga OpenBota.** Jeden zalogowany klient widzi hosty, przestrzenie, pliki i oczekujące decyzje. Moxxy daje dostęp przez boty oraz widoki webowe, a jego dawny klient mobilny został usunięty 26 X. | [Web OpenBota][web] · [Zmiana Moxxy][mobilegone] · [Kanał web Moxxy][mweb] |
| Zainicjować i powtórzyć konkretny rodzaj pracy | **Przewaga OpenBota w odkrywaniu zastosowań.** Publiczne profile mają opis wyniku i liczniki. Moxxy ma galerię, generowanie i edycję umiejętności. W pustej rozmowie kod wyświetla „Ready when you are” i zachętę do napisania wiadomości. Użytkownik sam musi wymyślić pierwszy dobry przykład. | [Katalog][agents] · [Galeria Moxxy][gallery] · [Pusta rozmowa][empty] |
| Utrzymać kilka agentów i przekazywać zadania w zespole | **Przewaga OpenBota w koordynacji.** Trwały profil, kolejka, wspólny kanał, właściciel i przekazanie zadania składają się na jedną funkcję. Moxxy ma równoległe projekty, subagentów, tryb research, panel aktywnych prac i wskazanie „Needs you”. To solidna podstawa dla widoku przekrojowego. | [Kanały OpenBota][channels] · [Panel Agents Moxxy][mpane] · [Aktywność sesji][mactivity] |
| Kontrolować pracę na zarządzanym stanowisku i ją audytować | **Przewaga Moxxy w badanym zakresie.** Wspólny silnik polityk dla narzędzi Moxxy, reguły organizacyjne, lokalny audyt z łańcuchem skrótów i eksport OTLP tworzą spójny mechanizm inspekcji. OpenBot także ma poziomy workspace/ask/full zależne od dostawcy, role i pytania o zgodę. Ogólne ostrzeżenie w README upraszcza rzeczywisty kontrakt. | [Silnik uprawnień][mperm] · [Audyt Moxxy][maudit] · [Poziomy dostępu OpenBota][access] |
| Rozszerzyć sam mechanizm działania agenta | **Przewaga Moxxy dla autora rozszerzeń.** Publiczne SDK pozwala wymieniać m.in. provider, strategię prowadzenia pracy, zarządzanie kontekstem i kanał. OpenBot oferuje dostawców, ACP, MCP i dystrybucję umiejętności. Jego przewagą jest gotowość tych dodatków do użycia w trwałym zespole. | [Architektura Moxxy][march] · [Dostawcy OpenBota][providers] · [Dystrybucja OpenBota][plugins] |
| Prowadzić rozmowę w terminalu i wracać do jej przebiegu | **Przewaga Moxxy dla pracy CLI.** Ink, interaktywny czat, tryb jednorazowy, odtwarzanie dziennika, kompakcja i przywoływanie wcześniejszych tur. OpenBot ma CLI/API automatyzacji i lokalne przechowywanie historii. Jego główny interfejs to aplikacja zespołowa. | [Architektura Moxxy][march] · [CLI i komendy OpenBota][automate] |
| Pracować prywatnie i diagnozować koszty | **Różne przewagi.** Moxxy oferuje lokalne statystyki przy niewielkiej ilości danych produktowych po stronie operatora. OpenBot ma więcej informacji do poprawiania produktu, wykresy użycia hosta i pomiary wydajności. Ten wybór dotyczy zaufania użytkowników, nie tylko technologii. | [Analityka OpenBota][analytics] · [Pomiar Windows][profile] · [Dane Moxxy][mdata] |
| Obsługiwać zmiany w UI na wielu urządzeniach | **Przewaga OpenBota w pokryciu powierzchni.** Wspólne komponenty desktop/web i Storybook pomagają utrzymać więcej klientów. **Atut Moxxy:** spójny kontrakt wyglądu komunikatora i własna prostsza biblioteka. Nie ma pomiaru, który pokazywałby większą satysfakcję z jednego z tych stylów. | [UI OpenBota][ui] · [UI Moxxy][mdesign] |
| Trzymać agenta online przy zamkniętym laptopie | **Przewaga OpenBota w gotowej usłudze.** Można kupić host albo dołączyć własny. Moxxy potrafi działać jako runner i utrzymywać kanały jako usługi; obsługa przez komunikator nadal wymaga dostępnej maszyny. Po stronie Moxxy nie znalazłem równoważnego procesu zakupu i budzenia hosta w aplikacji. | [Hosting OpenBota][hosted] · [Usługi i kanały Moxxy][mf] |

## Co dodać, w jakiej kolejności i po czym ocenić wynik

Ocena **1–10** to mój priorytet dla Moxxy przy dzisiejszych dowodach. Rozdzielam atrakcyjność pomysłu od rozmiaru inwestycji. Koszt „mały” oznacza zmianę istniejącej powierzchni lub konfiguracji. „Średni” wymaga spięcia kilku elementów. „Duży” oznacza nowy stale utrzymywany klient lub usługę. **Progi poniżej są proponowanymi regułami decyzji w pilotażu, a nie odczytami adopcji.**

### 1. Trzy zadania gotowe do uruchomienia — 9/10, mały koszt

Osoba rozpoczynająca rozmowę powinna móc wpisać dowolne zadanie. Obok pola warto przetestować trzy podpowiedzi. „Napisz odpowiedź” prosi o wiadomość i proponuje szkic. „Porównaj dwa pliki” pokazuje najważniejsze różnice z odwołaniem do miejsca w obu plikach. „Ułóż plan z moich notatek” zamienia wklejony tekst w listę spraw i zaznacza podane terminy. Priorytet 9/10 dotyczy sprawdzenia takich przykładów. Wybór tych trzech nazw jest hipotezą. [Katalog umiejętności][skills] · [Wbudowane umiejętności Moxxy][mskills] · [Punkt wejścia][empty]

Fryzjer może przygotować odpowiedź klientce, która chce przełożyć wizytę. Prawnik może porównać dwie wersje umowy, a księgowa dwa zestawienia i zobaczyć, które kwoty się różnią. Osoba pracująca w biurze może wyciągnąć ustalenia ze spotkania. Programista może w tej samej rozmowie poprosić o sprawdzenie zmian w kodzie. To przykładowe zastosowania do przetestowania w tych grupach.

**Jak to sprawdzić.** Zaprosić po cztery osoby z pracy biurowej, księgowości, prawa, usług i programowania. Poprosić każdą o jedno zadanie, które wykonywała w ubiegłym tygodniu, zanim zobaczy podpowiedzi. Sprawdzić, czy potrafi zacząć, czy wynik przydał się w pracy i czy wróciła z kolejną sprawą w ciągu 14 dni. Robocze progi dla całej próby to użyteczny wynik u 12 z 20 osób i powrót u 6 z 20. Pokazać również wyniki oraz trudności w każdej grupie. Cztery osoby w zawodzie wystarczą do znalezienia problemów z językiem ekranu, ale nie do oszacowania popytu w całej branży.

### 2. „Czeka na Ciebie” na sparowanym telefonie — 9/10 jako pilotaż, średni koszt

Gdy rozmowa rozpoczęta przy komputerze potrzebuje decyzji, na telefon ma trafić krótkie pytanie z nazwą sprawy. Na przykład fryzjer przygotował dwa dostępne terminy i wychodzi do klientki. Moxxy może zapytać, który termin wpisać do szkicu odpowiedzi. W pierwszej próbie można sprawdzić istniejące kanały u osób, które z nich korzystają, i osobno zapisać, ile pozostałych osób woli otworzyć sprawę w przeglądarce telefonu. Po decyzji desktop oraz telefon mają pokazać ten sam wynik. Po wygaśnięciu prośby lub odpowiedzi z innego urządzenia przyciski powinny wskazywać stan końcowy. Dodać listę oczekujących spraw i ostatnich decyzji. To rozwija już działające pytania, przyciski w botach, identyfikatory sesji i lokalne polityki. Wymaga dopasowania osoby, hosta i sesji oraz minimalnej treści w powiadomieniu, zwłaszcza gdy nazwę pliku lub fragment polecenia uznaje się za poufne. [Telegram Moxxy][tgap] · [Discord Moxxy][dcap] · [Zgłoszenie iOS][approval] · [Przejście do wątku][threadsissue]

**Dlaczego obejmować pytania i zgody?** Anthropic w badaniu interaktywnych sesji Claude Code przypisał **35%** sklasyfikowanych przyczyn samodzielnych zatrzymań agenta do przedstawienia człowiekowi wyboru podejścia, a **11%** do prośby o zgodę lub potwierdzenie. To rozkład przyczyn zatrzymania, nie udział wszystkich sesji. Z kolei GitHub już w 2020 r. raportował prawie **700 tys. przeglądów kodu** i ponad **350 tys. scaleń** wykonanych w aplikacji mobilnej od jej premiery. Oba badania opisują pracę z kodem. Częstotliwość podobnych decyzji w biurze, kancelarii lub salonie pozostaje do sprawdzenia. Najbardziej bezpośrednimi dowodami pozostają zgłoszenia i recenzje samego OpenBota. [Anthropic][anthropic] · [GitHub Mobile][ghmobile] · [Zgłoszenie nieaktualnych przycisków][stale]

**Test decyzji.** Rekrutować spośród osób, które w poprzednim tygodniu miały przynajmniej dwie rozmowy faktycznie czekające na ich decyzję. U 20 takich osób porównać medianę czasu „utworzenie prośby → decyzja” z tygodnia bazowego i dwóch tygodni pilotażu. Raportować liczbę osób, liczbę próśb, medianę dla każdej osoby i powroty w oddzielne dni. Proponowany próg: 8/20 używa zdalnej decyzji w co najmniej dwóch dniach, a mediana osobistych czasów oczekiwania spada o co najmniej 25%. Każde wykonanie po wygasłej lub powtórzonej zgodzie wstrzymuje rozszerzanie pilotażu. Jeśli ludzie korzystają i potrafią wskazać czego kanał nie obsługuje, wtedy ocenić koszt własnego klienta.

### 3. Jeden widok prac trwających w różnych projektach — 8/10, średni koszt

Rozbudować istniejące „Needs you” i panel Agents o listę „Czeka na mnie / Pracuje / Zakończone”, z właścicielem, projektem i powrotem do właściwego wątku. Największą szansę widzę u ludzi prowadzących kilka długich zadań jednocześnie. W badaniu Cursor w ciągu 28 dni **25,2%** użytkowników z przedziału zużycia tokenów p50–p90 otworzyło nowy czat, gdy co najmniej jeden inny agent pracował; przy co najmniej dwóch już pracujących odsetek spadał do **3,1%**. U najbardziej zaangażowanych było to **86,6% i 40,4%**. W próbce USA jest też autor opisujący regularne korzystanie z wielu agentów OpenBota. Ocena 8/10 dotyczy osób, które już prowadzą kilka spraw jednocześnie. Dane Cursor opisują użytkowników narzędzia programistycznego. Podczas prób z pozostałymi zawodami warto zapytać, czy lista pomaga odnaleźć konkretną sprawę, np. ofertę czekającą na odpowiedź klienta. [Cursor][cursor] · [Recenzje użytkowników][reviewsus] · [Panel Moxxy][mpane]

**Test decyzji.** Włączyć widok osobom z co najmniej dwoma faktycznie aktywnymi projektami. Sprawdzić, czy wracają przez niego do prac w dwóch różnych tygodniach oraz czy szybciej odnajdują zadanie oczekujące na reakcję. Nie zwiększać liczby miejsc nawigacji użytkownikom prowadzącym jedną rozmowę, zanim przewaga nad paskiem bocznym będzie widoczna.

### 4. Minimalny pomiar wyniku i dobrowolna diagnostyka — 8/10, mały lub średni koszt

Na potrzeby dwóch pierwszych prób wystarczą liczniki lokalne: zaproszeni uczestnicy, pokazanie scenariusza, rozpoczęcie, wynik potwierdzony przez człowieka, kolejny dzień użycia i czas czekania. Na koniec tygodnia uczestnik może przekazać agregat. Osobną zgodą można objąć diagnostykę techniczną, np. opóźnienie startu, błędy transportu lub zawieszenia UI z podziałem na system i wersję aplikacji. Powodem jest konkretna wartość diagnostyczna pokazana na 173 komputerach w OpenBocie. Nie ma uzasadnienia do zbierania promptów, ścieżek czy treści poleceń w tym celu. [Pomiar źródłowy][profile] · [Kontrakt prywatności Moxxy][mdata]

### Co odłożyć

| Pomysł | Ocena na teraz | Co uzasadniłoby inwestycję |
|---|---:|---|
| Przywrócenie pełnej aplikacji iOS/Android | **5/10** | Powtarzalne użycie mobilnych decyzji w Moxxy oraz udokumentowane potrzeby, których nie spełniają komunikatory i cienki klient webowy, np. praca z plikami lub kilkoma zaufanymi hostami. Trzeba uwzględnić koszt drugiego UI, push, reconnect i zgodności wersji. |
| Rozszerzenie Chrome | **5/10** | Własne obserwacje, że powtarzane logowanie albo ręczne przenoszenie konkretnej karty zatrzymuje zadania. Wówczas pilotaż świadomego przekazania jednej karty do rozmowy. 40 tys. użytkowników rozszerzenia OpenBot dotyczy wszystkich jego funkcji razem. |
| Płatne hosty działające 24/7 | **4/10** | Powtarzające się przerwy przez wyłączony komputer u naszych użytkowników, udany pilotaż na własnym hostingu oraz płatne zobowiązania pokrywające koszt i wsparcie. W publicznych źródłach nie znalazłem udziału płacących za host ani marży. |
| Pełny marketplace z publikacją i płatnościami | **4/10** | Powtórne uruchomienia wybranych scenariuszy i niezależni autorzy chcący publikować. Liczniki pobrań uzasadniają dobrą prezentację zastosowań; nie ustalają ceny ani popytu na obrót rozszerzeniami. |
| Zegarki, CarPlay, własny TURN od pierwszego dnia | **2–3/10** | Dla zegarków i auta brakuje rozbicia na aktywnych odbiorców. Dla TURN potrzebne są pomiary niezawodności, kosztu i prywatności wybranego zdalnego scenariusza. Otwarte połączenia konkurenta nie uzasadniają samodzielnej eksploatacji tej infrastruktury przez Moxxy. |

## Jak sprawdzić liczby i czego jeszcze nie wiadomo

1. **Kod i wersje.** Porównałem manifesty, implementacje, kontrakty i historię Git. Katalog OpenBota miał lokalne zmiany administracyjne i dodatkowe materiały z poprzednich analiz. Podstawą ustaleń o produkcie są śledzone pliki badanej rewizji. Raport nie korzysta z prywatnych paneli, opisów sesji użytkowników ani sekretów. Nie uruchamiałem instalatorów i nie mierzyłem aplikacji na fizycznych urządzeniach.
2. **Migawka publicznych danych.** Odczyty wykonano około **22:45–22:52 UTC 10 XII**. JSON zachowuje identyfikatory wydań, daty publikacji, nazwy plików, liczniki, pierwszych 20 pozycji każdego z dwóch rankingów i identyfikatory przykładów recenzji. Przy ponownym pobraniu liczby mogą już być wyższe. [Migawka](openbot-moxxy-2026-12-10-dane.json)
3. **Próba recenzji.** Pobrano pierwszą stronę najnowszych recenzji tekstowych USA i Polski. Jako bezpośrednie przykłady pracy zdalnej zaliczyłem opisy własnego zachowania, np. monitorowania działającego komputera z drugiego urządzenia. Pochwały funkcji bez osobistego przykładu nie weszły do wskazanego minimum. Raporty problemów w GitHub są oddzielnym źródłem.
4. **Dane o Moxxy.** W publicznym trackerze kwerendy `is:issue mobile in:title`, `phone in:title`, `template in:title` i `approval in:title` zwróciły po **0** wyników na dzień odczytu. Sprawdza to tylko angielskie słowo w tytule publicznego issue. Inne sformułowania, PR-y, rozmowy i prywatny feedback pozostają poza próbą. Publiczne dane nie wystarczają do przypisania bazie Moxxy adopcji konkurenta. [Przykładowa kwerenda Moxxy][mquery]
5. **Brakujące mianowniki.** Nie ustaliłem publicznego szeregu WAU OpenBota według funkcji, retencji szablonów, odsetka zgód udzielanych z telefonu, płacących za hosting ani równoważnych wskaźników dla Moxxy. Wartość **3 650 aktywnych hostów** w kalkulacji architektonicznej OpenBota jest przez autora oznaczona jako szacunek bez pomiaru. Nie użyłem jej do kalkulacji adopcji. [Ograniczenia kalkulacji][estimate] · [Definicje wskaźników][analytics]

Po dwóch tygodniach pilotażu decyzję o dalszym finansowaniu można oprzeć na liczbie uczestników, którzy wrócili, oraz konkretnych problemach, które pozostały po użyciu funkcji.

[access]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/packages/contracts/src/ipc-agent-admin.ts
[agents]: https://api.openbot.run/v1/marketplace/agents/?sort=installs&limit=20
[analytics]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/ANALYTICS.md
[analyticsarch]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/architecture/analytics.md
[androidissue]: https://github.com/nightly-labs/openbot/issues/27874
[anthropic]: https://www.anthropic.com/research/measuring-agent-autonomy
[apple]: https://apps.apple.com/us/app/openbot-run/id6807024266
[approval]: https://github.com/nightly-labs/openbot/issues/20424
[automate]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/automation.md
[cache]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/apps/mobile/src/features/workspace/model/workspace-cache.ts
[capacity]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/architecture/signal-capacity.md#L17-L53
[car]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/architecture/car-play.md
[channels]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/architecture/channels-and-messaging.md
[chrome]: https://chromewebstore.google.com/detail/openbot/eggdpikcggoicfcfdpdihfkinajchpfj?hl=en
[codexskills]: https://arxiv.org/html/2606.26959v1#S5.SS3
[computer]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/architecture/computer-use.md
[cursor]: https://cursor.com/insights/the-asymmetry-of-token-consumption
[dcap]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/packages/plugin-channel-discord/src/channel/approval-prompt.ts
[empty]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/apps/desktop/src/chat/chat-surface/EmptyState.tsx
[estimate]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/architecture/host-state-durable-object.md#L259-L265
[gallery]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/apps/desktop/src/settings/skills/SkillGallery.tsx
[ghmobile]: https://github.blog/news-insights/product-news/even-better-code-review-in-github-for-mobile/
[hosted]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/hosted-servers.md
[lic]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/LICENSE
[maccount]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/apps/account-sync/README.md
[mactivity]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/apps/desktop/src/attention/useSessionActivity.ts
[march]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/apps/docs/src/content/docs/architecture.md
[maudit]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/packages/core/src/audit/otlp-exporter.ts
[mdata]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/docs/data-flow.md
[mdesign]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/docs/desktop-design.md
[mf]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/docs/features.md
[mlic]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/LICENSE
[mobiledoc]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/apps/mobile/README.md
[mobilegone]: https://github.com/moxxy-ai/moxxy/commit/191a5b4653672a910b25cef794a1938ff398ed2c
[mobilepkg]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/apps/mobile/package.json
[mpane]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/apps/desktop/src/shell/surfaces/agents/AgentsPane.tsx
[mperm]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/packages/core/src/permissions/engine.ts
[mquery]: https://github.com/search?q=repo%3Amoxxy-ai%2Fmoxxy+is%3Aissue+mobile+in%3Atitle&type=issues
[mskills]: https://github.com/moxxy-ai/moxxy/tree/94dd7766f29a6e3d61422507169d31a0b736d123/packages/skills-builtin/skills
[mstyle]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/apps/mobile/global.css
[mupdate]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/docs/desktop-self-update.md
[musage]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/packages/plugin-usage-stats/src/index.ts
[mweb]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/packages/plugin-channel-web/src/channel.ts
[mx]: https://github.com/moxxy-ai/moxxy/tree/94dd7766f29a6e3d61422507169d31a0b736d123
[npm]: https://api.npmjs.org/downloads/point/2026-11-09:2026-12-08/@moxxy/cli
[oagents]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/architecture/agents.md
[ob]: https://github.com/nightly-labs/openbot/tree/8d840bf6c5f897b0e601ba60dfd9f38e4d844509
[opkg]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/package.json
[play]: https://play.google.com/store/apps/details?id=run.openbot.mobile&hl=en&gl=US
[plugins]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/plugin-distribution.md
[poly]: https://polyformproject.org/licenses/noncommercial/1.0.0/
[profile]: https://github.com/nightly-labs/openbot/commit/9f2557c8404b5879c112435e37f5ac9b54168524
[providers]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/architecture/providers.md
[receipts]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/apps/auth-api/src/server/agent-marketplace.ts#L476-L500
[region]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/packages/telemetry/src/analytics-region.ts
[releasesm]: https://api.github.com/repos/moxxy-ai/moxxy/releases?per_page=100
[releaseso]: https://api.github.com/repos/nightly-labs/openbot/releases?per_page=100
[remote]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/remote/README.md
[reviewspl]: https://itunes.apple.com/pl/rss/customerreviews/page=1/id=6807024266/sortby=mostrecent/json
[reviewsus]: https://itunes.apple.com/us/rss/customerreviews/page=1/id=6807024266/sortby=mostrecent/json
[selfhost]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/self-hosted-server.md
[servers]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/architecture/servers.md
[service]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/src/backend/agent-service.ts
[skillreceipts]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/apps/auth-api/src/server/skill-marketplace.ts#L618-L642
[skills]: https://api.openbot.run/v1/skills/?sort=installs&limit=20
[stale]: https://github.com/nightly-labs/openbot/issues/26831
[structauth]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/apps/auth-api/wrangler.jsonc
[structure]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/architecture/structure.md
[tgap]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/packages/plugin-telegram/src/channel/approval-prompt.ts
[threadsissue]: https://github.com/nightly-labs/openbot/issues/11874
[ticket]: https://github.com/nightly-labs/openbot/commit/aa1011f94dab760347f0cabb5a70a5d130c54563
[tokens]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/packages/brand/src/tokens.css
[transport]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/apps/mobile/src/features/workspace/components/server-connection.tsx
[ui]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/ui-foundation.md
[watch]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/architecture/watch-relay.md
[web]: https://github.com/nightly-labs/openbot/blob/8d840bf6c5f897b0e601ba60dfd9f38e4d844509/docs/web-client.md
[mdesk]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/apps/desktop/package.json
[mlock]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/pnpm-lock.yaml
[mconn]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/docs/agent-connections.md
[mtunnel]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/packages/plugin-tunnel-proxy/README.md
[mbrowser]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/docs/browser-use/README.md
[mcomputer]: https://github.com/moxxy-ai/moxxy/blob/94dd7766f29a6e3d61422507169d31a0b736d123/docs/computer-use-rebuild/README.md
