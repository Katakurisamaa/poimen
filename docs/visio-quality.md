# Mesurer la qualité des appels de formation

Les mesures se trouvent dans **Outils de réunion → Qualité**. Le diagnostic JSON contient les observations de l’appareil qui le télécharge. Le pic correspond aux participants vus pendant l’appel. Une interruption comptée correspond à une connexion avec un autre participant qui est passée en récupération. Un tiret signifie que le navigateur n’a pas fourni la mesure.

## Essai avant une formation

1. Utiliser une salle de test, deux appareils sur des réseaux distincts et un quiz déjà prêt. Vérifier l’admission, la désignation du coanimateur, les mains levées et la projection de l’écran, du quiz puis de sa correction.
2. Pendant un échange, changer de réseau sur un appareil. Noter le temps avant de retrouver l’audio et la vidéo. Vérifier que la salle d’attente, les mains et la scène restent cohérentes après la reconnexion. Refaire l’essai sur mobile.
3. Répéter à 2, 5, 10 et au nombre habituel de participants si l’audio reste exploitable. À chaque taille, laisser les caméras actives, parler à tour de rôle, partager du texte à l’écran, puis projeter le quiz. Inclure au moins une connexion mobile utilisée en conditions habituelles.
4. Télécharger les diagnostics de l’organisateur et de deux participants à chaque taille. Noter le nombre de caméras actives, les réseaux utilisés et les interruptions audibles. Comparer les interruptions, le rapport `poorSamples / samples`, `maxRttMs`, `maxPacketLoss` et le nombre de passages en audio prioritaire (`adaptations`). Les maximums isolés servent à repérer des épisodes à examiner.

## Quand évaluer un SFU

Comparer le premier effectif où plusieurs appareils signalent des coupures répétées ou un partage illisible avec l’effectif habituel des formations. Si les difficultés reviennent dans plusieurs essais, évaluer un SFU avec le même scénario, les mêmes appareils et les mêmes effectifs. Un SFU permet à chaque participant d’envoyer ses flux au serveur, qui les redistribue aux autres. Le relais TURN répond au problème distinct des réseaux qui bloquent la connexion directe.
