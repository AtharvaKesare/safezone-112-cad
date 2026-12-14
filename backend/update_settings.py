path = r'd:\Final Year\SafeZone\backend\safezone_core\settings.py'
with open(path, 'r', encoding='utf-8') as f:
    lines = f.readlines()

new_lines = []
for line in lines:
    if line.startswith("ALLOWED_HOSTS = []"):
        new_lines.append("ALLOWED_HOSTS = ['*']\n")
        new_lines.append("CORS_ALLOW_ALL_ORIGINS = True\n")
    elif "'django.contrib.staticfiles'," in line:
        new_lines.append(line)
        new_lines.append("    'corsheaders',\n")
        new_lines.append("    'rest_framework',\n")
        new_lines.append("    'api',\n")
    elif "MIDDLEWARE = [" in line:
        new_lines.append(line)
        new_lines.append("    'corsheaders.middleware.CorsMiddleware',\n")
    else:
        new_lines.append(line)

with open(path, 'w', encoding='utf-8') as f:
    f.writelines(new_lines)

print("Settings successfully modified!")
