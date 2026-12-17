# Lijstweergave voor bestellingen

Voer vanaf de hoofdmap `stam test components TablePreview` uit. De browsertest schrijft de PNG’s naast dit bestand. De breedte in de bestandsnaam is de viewport in CSS-pixels. De beelden van Spaghettiavond (dinner-*) zijn 390 × 780, 880 × 1250 of 1280 × 1250 px. De automatische ledenlijst is 390 × 780 px. De desktopbeelden met Weergave open zijn 1035 px hoog. De kolombeelden zijn 880 × 680 en 1280 × 680 px. De overige beelden zijn 720 px hoog. Gebruik `stam test components TablePreview -t Spaghettiavond` voor de scènes uit de pitch.

De preview gebruikt de standaard testapp en de bestaande ModernTableView. De lijst staat in het standaard slot, met Weergave via Teleport naast Filter. Alleen de preview verbergt de kolommen in lijstmodus. De mobiele referentie gebruikt de bestaande tabel zonder lijst of extra knop.

De gegevens zijn fictief. De navigatie- en actieknoppen tonen de context van de webshop. Ze versturen geen e-mails, wijzigen geen bestellingen en openen geen productieroutes. De vinkjes voor status en methode zijn per scène gekozen. Groeperen wijzigt de vinkjes niet. De beelden tonen ontwerpkeuzes voor selectie, groepen, grote tellingen en laden. De scrolltest plaatst de voorbeeldrij op de beoogde positie voor de vergelijking. De preview implementeert geen virtualisatie, serverfilters of opslag van voorkeuren.
