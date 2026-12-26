# Repository Coverage

[Full report](https://htmlpreview.github.io/?https://github.com/tonyp7/ifrit/blob/python-coverage-comment-action-data/htmlcov/index.html)

| Name                                        |    Stmts |     Miss |   Branch |   BrPart |   Cover |   Missing |
|-------------------------------------------- | -------: | -------: | -------: | -------: | ------: | --------: |
| app/api/auth.py                             |       62 |        5 |       10 |        2 |     90% |100, 104-105, 127-\>131, 129-130 |
| app/api/companies.py                        |      146 |        7 |       26 |        4 |     94% |172, 177-179, 197, 253, 288 |
| app/api/files.py                            |       33 |        5 |       10 |        1 |     86% |41-43, 45-46 |
| app/api/invoice\_template.py                |      105 |        8 |       10 |        1 |     92% |54, 63-64, 99-100, 140-142 |
| app/api/invoices.py                         |      172 |        8 |       16 |        1 |     95% |185-187, 331-332, 365, 379, 424 |
| app/api/projects.py                         |      232 |        6 |       14 |        1 |     97% |62, 182-183, 240, 338-339 |
| app/api/users.py                            |       66 |        2 |        6 |        0 |     97% |   80, 101 |
| app/auth/dependencies.py                    |       28 |        2 |        6 |        0 |     94% |     26-27 |
| app/auth/security.py                        |       44 |        0 |        4 |        1 |     98% |   72-\>74 |
| app/core/body\_limit.py                     |       33 |        4 |       12 |        1 |     89% |31-32, 40-41 |
| app/core/db.py                              |       11 |        2 |        0 |        0 |     82% |     17-18 |
| app/main.py                                 |       53 |        1 |        6 |        1 |     97% |        64 |
| app/pdf/odt.py                              |      212 |       16 |       88 |        9 |     90% |60-\>58, 64-65, 139, 161-162, 173-175, 211, 214, 256-\>exit, 274-277, 288, 314 |
| app/pdf/runner.py                           |      140 |       12 |       18 |        1 |     92% |217-219, 255-265, 267-268 |
| app/pdf/validate.py                         |      176 |        4 |       86 |        1 |     98% |84-85, 102-103, 248-\>244 |
| app/schemas/company.py                      |      130 |        6 |       40 |        6 |     93% |38, 102, 133, 135, 187, 220 |
| app/schemas/invoice.py                      |      153 |        1 |       42 |        1 |     99% |       158 |
| app/schemas/project.py                      |       77 |        3 |       24 |        3 |     94% |102, 104, 152 |
| app/schemas/user.py                         |       63 |        4 |       24 |        4 |     91% |34, 72, 104, 107 |
| app/services/app\_settings.py               |       52 |        1 |        8 |        1 |     97% |        54 |
| app/services/company\_service.py            |      133 |        2 |       24 |        1 |     98% |     62-63 |
| app/services/file\_storage\_service.py      |      316 |       14 |       56 |        7 |     94% |327, 333, 335-336, 487, 577-579, 610-\>exit, 653-654, 655-\>628, 695-698 |
| app/services/invoice\_numbering\_service.py |       84 |        0 |       22 |        1 |     99% | 59-\>exit |
| app/services/invoice\_service.py            |      510 |       14 |      154 |       16 |     95% |347, 482, 646, 760, 789, 822, 902, 968-\>976, 971, 1179, 1328, 1374, 1408-\>1410, 1424, 1441-1442, 1470-\>1472 |
| app/services/project\_file\_service.py      |       57 |        0 |        8 |        1 |     98% |120-\>exit |
| app/services/project\_service.py            |      290 |        5 |       76 |        5 |     97% |279, 329, 359, 408, 433 |
| app/services/report\_export\_service.py     |      388 |        4 |       98 |        7 |     98% |84-\>87, 102-\>100, 104, 126-\>123, 128, 854, 868 |
| app/services/time\_entry\_service.py        |      185 |        3 |       64 |        4 |     97% |501, 540-\>553, 614, 704 |
| app/services/user\_service.py               |      104 |        1 |       20 |        1 |     98% |       118 |
| **TOTAL**                                   | **5378** |  **140** | **1102** |   **82** | **97%** |           |

52 files skipped due to complete coverage.


## Setup coverage badge

Below are examples of the badges you can use in your main branch `README` file.

### Direct image

[![Coverage badge](https://raw.githubusercontent.com/tonyp7/ifrit/python-coverage-comment-action-data/badge.svg)](https://htmlpreview.github.io/?https://github.com/tonyp7/ifrit/blob/python-coverage-comment-action-data/htmlcov/index.html)

This is the one to use if your repository is private or if you don't want to customize anything.

### [Shields.io](https://shields.io) Json Endpoint

[![Coverage badge](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/tonyp7/ifrit/python-coverage-comment-action-data/endpoint.json)](https://htmlpreview.github.io/?https://github.com/tonyp7/ifrit/blob/python-coverage-comment-action-data/htmlcov/index.html)

Using this one will allow you to [customize](https://shields.io/endpoint) the look of your badge.
It won't work with private repositories. It won't be refreshed more than once per five minutes.

### [Shields.io](https://shields.io) Dynamic Badge

[![Coverage badge](https://img.shields.io/badge/dynamic/json?color=brightgreen&label=coverage&query=%24.message&url=https%3A%2F%2Fraw.githubusercontent.com%2Ftonyp7%2Fifrit%2Fpython-coverage-comment-action-data%2Fendpoint.json)](https://htmlpreview.github.io/?https://github.com/tonyp7/ifrit/blob/python-coverage-comment-action-data/htmlcov/index.html)

This one will always be the same color. It won't work for private repos. I'm not even sure why we included it.

## What is that?

This branch is part of the
[python-coverage-comment-action](https://github.com/marketplace/actions/python-coverage-comment)
GitHub Action. All the files in this branch are automatically generated and may be
overwritten at any moment.