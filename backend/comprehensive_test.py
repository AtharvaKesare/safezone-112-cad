"""
SAFEZONE - COMPREHENSIVE SYSTEM TEST RUNNER
Runs the isolated Django REST APITestCase suite in api/tests.py
without mutating production db.sqlite3.
"""
import os
import sys
import django
from django.core.management import call_command


def main():
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'safezone_core.settings')
    django.setup()
    print('=' * 60)
    print('  SAFEZONE — COMPREHENSIVE AUTOMATED TEST SUITE')
    print('=' * 60)
    call_command('test', 'api', verbosity=2)


if __name__ == '__main__':
    main()
