"""Suite complète de tests de non-régression du projet Prospections.
Exécute l'ensemble des modules de tests unitairement et mesure le temps d'exécution.
"""
import time
import unittest

def main():
    start_time = time.time()
    loader = unittest.TestLoader()
    suite = unittest.TestSuite()

    test_modules = [
        "test_web",
        "test_recherche",
        "test_geo",
        "test_followup",
        "test_network",
    ]

    for mod_name in test_modules:
        mod = __import__(mod_name)
        suite.addTests(loader.loadTestsFromModule(mod))

    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    duration = time.time() - start_time

    print("\n" + "=" * 60)
    print(f"Total tests exécutés : {result.testsRun}")
    print(f"Succès               : {result.testsRun - len(result.failures) - len(result.errors)}")
    print(f"Échecs / Erreurs     : {len(result.failures)} / {len(result.errors)}")
    print(f"Temps total d'exéc.  : {duration:.3f} s")
    print("=" * 60)

    if not result.wasSuccessful():
        exit(1)

if __name__ == "__main__":
    main()
